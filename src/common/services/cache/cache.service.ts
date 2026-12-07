import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Env } from 'src/configs/env.schema';
import { RedisService } from 'src/database/redis.service';

const LOCK_TTL_SECONDS = 15;
const LOCK_WAIT_ATTEMPTS = 8;
const LOCK_WAIT_INTERVAL_MS = 50;
const JITTER_RATIO = 0.1;

type CacheLookup<T> = { status: 'hit'; value: T } | { status: 'miss' } | { status: 'unavailable' };

type LockResult = { status: 'acquired'; token: string } | { status: 'locked' } | { status: 'unavailable' };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

  private async lookup<T>(key: string): Promise<CacheLookup<T>> {
    try {
      const value = await this.redisService.get<T>(key);
      return value === null ? { status: 'miss' } : { status: 'hit', value };
    } catch (error) {
      this.logger.warn(`Falha ao ler o cache (${key}). Seguindo sem cache.`, error);
      return { status: 'unavailable' };
    }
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
