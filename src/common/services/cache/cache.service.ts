import { createHash, randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from 'src/configs/env.schema';
import { RedisService } from 'src/database/redis.service';

const LOCK_TTL_SECONDS = 15;
const LOCK_WAIT_ATTEMPTS = 8;
const LOCK_WAIT_INTERVAL_MS = 50;
const JITTER_RATIO = 0.1;

type CacheLookup<T> = { status: 'hit'; value: T } | { status: 'miss' } | { status: 'unavailable' };

type CacheManyLookup<T> = { status: 'ok'; values: Map<string, T>; missingKeys: string[] } | { status: 'unavailable' };

type LockResult = { status: 'acquired'; token: string } | { status: 'locked' } | { status: 'unavailable' };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mergeValues<T>(base: Map<string, T>, extra: Map<string, T>): Map<string, T> {
  return new Map([...base, ...extra]);
}

/**
 * TTL com jitter apenas positivo: a entrada nunca expira antes do TTL
 * informado, mas pode viver um pouco mais. Como as chaves de listagem de
 * pedidos são "bucketizadas" pelo tempo, o valor extra é simplesmente
 * descartado quando o bucket muda.
 */
export function applyCacheJitter(ttlSeconds: number): number {
  const maxJitter = Math.max(1, Math.floor(ttlSeconds * JITTER_RATIO));
  return ttlSeconds + Math.floor(Math.random() * maxJitter);
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  private readonly enabled: boolean;

  constructor(
    private readonly configService: ConfigService<Env>,
    private readonly redisService: RedisService,
  ) {
    this.enabled = this.configService.get<boolean>('CACHE_ENABLED') ?? true;
  }

  /**
   * Cache-aside com proteção contra stampede.
   *
   * - Em caso de cache hit, retorna o valor sem executar o loader.
   * - Em caso de miss, apenas uma instância executa o loader; as demais
   *   aguardam brevemente pelo valor compartilhado.
   * - Falhas do Redis degradam para execução direta do loader, sem derrubar
   *   a rota.
   * - Erros do loader são propagados sem serem mascarados como falha de cache.
   */
  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    if (!this.enabled) return loader();

    const firstLookup = await this.lookup<T>(key);
    if (firstLookup.status === 'hit') return firstLookup.value;
    if (firstLookup.status === 'unavailable') return loader();

    const lock = await this.acquireLock(key);
    if (lock.status === 'unavailable') return loader();
    if (lock.status === 'locked') {
      const shared = await this.waitForValue<T>(key);
      return shared.status === 'hit' ? shared.value : loader();
    }

    try {
      const rechecked = await this.lookup<T>(key);
      if (rechecked.status === 'hit') return rechecked.value;

      const value = await loader();
      await this.store(key, value, ttlSeconds);
      return value;
    } finally {
      await this.releaseLock(key, lock.token);
    }
  }

  /**
   * Versão em lote do cache-aside para APIs que aceitam múltiplos itens por
   * chamada (ex.: escrow de pedidos da Shopee).
   *
   * O loader recebe apenas as chaves ausentes e devolve um Map indexado pela
   * própria chave de cache. Assim é possível manter a chamada em lote à API
   * externa sem perder o cache individual de cada item.
   */
  async getManyOrSet<T>(
    keys: string[],
    ttlSeconds: number,
    loader: (missingKeys: string[]) => Promise<Map<string, T>>,
  ): Promise<Map<string, T>> {
    if (keys.length === 0) return new Map();
    if (!this.enabled) return loader(keys);

    const firstLookup = await this.lookupMany<T>(keys);
    if (firstLookup.status === 'unavailable') return loader(keys);
    if (firstLookup.missingKeys.length === 0) return firstLookup.values;

    const lockKey = this.batchLockKey(keys);
    const lock = await this.acquireLock(lockKey);
    if (lock.status === 'unavailable') {
      return mergeValues(firstLookup.values, await loader(firstLookup.missingKeys));
    }

    if (lock.status === 'locked') {
      const shared = await this.waitForMany<T>(keys);
      if (shared.status === 'unavailable' || shared.missingKeys.length === 0) {
        return shared.status === 'unavailable' ? loader(keys) : shared.values;
      }

      return mergeValues(shared.values, await loader(shared.missingKeys));
    }

    try {
      const rechecked = await this.lookupMany<T>(keys);
      const cached = rechecked.status === 'ok' ? rechecked.values : new Map<string, T>();
      const missingKeys = rechecked.status === 'ok' ? rechecked.missingKeys : keys;

      if (missingKeys.length === 0) return cached;

      const loaded = await loader(missingKeys);
      await this.storeMany(loaded, ttlSeconds);
      return mergeValues(cached, loaded);
    } finally {
      await this.releaseLock(lockKey, lock.token);
    }
  }

  /**
   * Invalida todas as entradas cujo prefixo seja informado.
   *
   * Usado quando dados do banco (ex.: custos/impostos) mudam e o relatório
   * composto precisa ser recalculado imediatamente, sem esperar o TTL.
   */
  async invalidateByPrefix(prefix: string): Promise<void> {
    if (!this.enabled) return;

    try {
      await this.redisService.deleteByPrefix(prefix);
    } catch (error) {
      this.logger.warn(`Falha ao invalidar o cache (${prefix}).`, error);
    }
  }

  private async lookup<T>(key: string): Promise<CacheLookup<T>> {
    try {
      const value = await this.redisService.get<T>(key);
      return value === null ? { status: 'miss' } : { status: 'hit', value };
    } catch (error) {
      this.logger.warn(`Falha ao ler o cache (${key}). Seguindo sem cache.`, error);
      return { status: 'unavailable' };
    }
  }

  private async lookupMany<T>(keys: string[]): Promise<CacheManyLookup<T>> {
    try {
      const cachedValues = await this.redisService.getMany<T>(keys);
      const values = new Map<string, T>();
      const missingKeys: string[] = [];

      keys.forEach((key, index) => {
        const value = cachedValues[index];

        if (value === null || value === undefined) {
          missingKeys.push(key);
        } else {
          values.set(key, value);
        }
      });

      return { status: 'ok', values, missingKeys };
    } catch (error) {
      this.logger.warn('Falha ao ler o cache em lote. Seguindo sem cache.', error);
      return { status: 'unavailable' };
    }
  }

  private async waitForMany<T>(keys: string[]): Promise<CacheManyLookup<T>> {
    let lastLookup: CacheManyLookup<T> = { status: 'unavailable' };

    for (let attempt = 0; attempt < LOCK_WAIT_ATTEMPTS; attempt++) {
      await sleep(LOCK_WAIT_INTERVAL_MS);

      lastLookup = await this.lookupMany<T>(keys);
      if (lastLookup.status === 'unavailable' || lastLookup.missingKeys.length === 0) return lastLookup;
    }

    return lastLookup;
  }

  private async waitForValue<T>(key: string): Promise<CacheLookup<T>> {
    for (let attempt = 0; attempt < LOCK_WAIT_ATTEMPTS; attempt++) {
      await sleep(LOCK_WAIT_INTERVAL_MS);

      const lookup = await this.lookup<T>(key);
      if (lookup.status !== 'miss') return lookup;
    }

    return { status: 'miss' };
  }

  private async store<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    try {
      await this.redisService.set(key, value, applyCacheJitter(ttlSeconds));
    } catch (error) {
      this.logger.warn(`Falha ao gravar o cache (${key}).`, error);
    }
  }

  private async storeMany<T>(values: Map<string, T>, ttlSeconds: number): Promise<void> {
    await Promise.all([...values].map(([key, value]) => this.store(key, value, ttlSeconds)));
  }

  private batchLockKey(keys: string[]): string {
    const digest = createHash('sha256')
      .update([...keys].sort().join('|'))
      .digest('hex')
      .slice(0, 32);
    return `cache:batch:${digest}`;
  }

  private async acquireLock(key: string): Promise<LockResult> {
    const token = randomUUID();

    try {
      const acquired = await this.redisService.setNx(`${key}:lock`, token, LOCK_TTL_SECONDS);
      return acquired ? { status: 'acquired', token } : { status: 'locked' };
    } catch (error) {
      this.logger.warn(`Falha ao adquirir o lock de cache (${key}). Seguindo sem lock.`, error);
      return { status: 'unavailable' };
    }
  }

  private async releaseLock(key: string, token: string): Promise<void> {
    try {
      await this.redisService.compareAndDelete(`${key}:lock`, token);
    } catch (error) {
      this.logger.warn(`Falha ao liberar o lock de cache (${key}).`, error);
    }
  }
}
