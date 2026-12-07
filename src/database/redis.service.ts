import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { Env } from 'src/configs/env.schema';

@Injectable()
export class RedisService {
  private redisClient: Redis;

  constructor(private readonly configService: ConfigService<Env>) {
    this.redisClient = new Redis({
      host: this.configService.getOrThrow<string>('REDIS_HOST'),
      password: this.configService.getOrThrow<string>('REDIS_PASSWORD'),
      port: this.configService.getOrThrow<number>('REDIS_PORT'),
    });
  }

  async get<T>(key: string): Promise<T | null> {
    const data = await this.redisClient.get(key);
    return data ? JSON.parse(data) : null;
  }

  /** Busca várias chaves em uma única chamada MGET, preservando a ordem. */
  async getMany<T>(keys: string[]): Promise<(T | null)[]> {
    if (keys.length === 0) return [];

    const values = await this.redisClient.mget(keys);
    return values.map((value) => (value ? JSON.parse(value) : null));
  }

  async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    const serialized = JSON.stringify(value);
    if (ttlSeconds) {
      await this.redisClient.set(key, serialized, 'EX', ttlSeconds);
    } else {
      await this.redisClient.set(key, serialized);
    }
  }

  async delete(key: string): Promise<void> {
    await this.redisClient.del(key);
  }

  pipeline() {
    return this.redisClient.pipeline();
  }

  async pttl(key: string): Promise<number> {
    return this.redisClient.pttl(key);
  }

  async pexpire(key: string, ms: number): Promise<void> {
    await this.redisClient.pexpire(key, ms);
  }

  /** Cria a chave apenas se ela ainda não existir (usado para locks). */
  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const result = await this.redisClient.set(key, value, 'EX', ttlSeconds, 'NX');
    return result === 'OK';
  }

  /** Remove a chave somente se o valor atual for igual ao informado. */
  async compareAndDelete(key: string, value: string): Promise<void> {
    await this.redisClient.eval(
      'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
      1,
      key,
      value,
    );
  }

  /** Remove todas as chaves que começam com o prefixo informado, usando SCAN. */
  async deleteByPrefix(prefix: string): Promise<void> {
    let cursor = '0';

    do {
      const [nextCursor, keys] = await this.redisClient.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
      cursor = nextCursor;

      if (keys.length > 0) {
        await this.redisClient.del(...keys);
      }
    } while (cursor !== '0');
  }
}
