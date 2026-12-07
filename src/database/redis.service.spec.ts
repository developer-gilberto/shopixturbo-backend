import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

const redisInstances: Array<Record<string, jest.Mock>> = [];

jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => {
    const instance = {
      get: jest.fn(),
      mget: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      eval: jest.fn(),
      scan: jest.fn(),
      pipeline: jest.fn(),
      pttl: jest.fn(),
      pexpire: jest.fn(),
    };
    redisInstances.push(instance);
    return instance;
  });
});

describe('RedisService', () => {
  let service: RedisService;
  let redisMock: Record<string, jest.Mock>;

  beforeEach(() => {
    redisInstances.length = 0;
    service = new RedisService({
      getOrThrow: jest.fn((key: string) => {
        if (key === 'REDIS_HOST') return 'localhost';
        return 6379;
      }),
    } as unknown as ConfigService);
    redisMock = redisInstances[0];
  });

  it('mantém valor nulo quando a chave não existe', async () => {
    redisMock.get.mockResolvedValue(null);

    await expect(service.get('chave')).resolves.toBeNull();
    expect(redisMock.get).toHaveBeenCalledWith('chave');
  });

  it('desserializa JSON armazenado na chave', async () => {
    redisMock.get.mockResolvedValue(JSON.stringify({ a: 1 }));

    await expect(service.get('chave')).resolves.toEqual({ a: 1 });
  });

  it('serializa valor ao gravar com TTL em segundos', async () => {
    redisMock.set.mockResolvedValue('OK');

    await service.set('chave', { a: 1 }, 60);

    expect(redisMock.set).toHaveBeenCalledWith('chave', JSON.stringify({ a: 1 }), 'EX', 60);
  });

  it('grava sem TTL quando nenhum é informado', async () => {
    redisMock.set.mockResolvedValue('OK');

    await service.set('chave', 'valor');

    expect(redisMock.set).toHaveBeenCalledWith('chave', JSON.stringify('valor'));
  });

  it('remove a chave', async () => {
    redisMock.del.mockResolvedValue(1);

    await service.delete('chave');

    expect(redisMock.del).toHaveBeenCalledWith('chave');
  });

  it('delega pipeline, pttl e pexpire ao cliente', async () => {
    const pipeline = { exec: jest.fn() };
    redisMock.pipeline.mockReturnValue(pipeline);
    redisMock.pttl.mockResolvedValue(123);

    expect(service.pipeline()).toBe(pipeline);
    await expect(service.pttl('chave')).resolves.toBe(123);

    await service.pexpire('chave', 500);
    expect(redisMock.pexpire).toHaveBeenCalledWith('chave', 500);
  });

  it('busca múltiplas chaves com MGET e desserializa os valores', async () => {
    redisMock.mget.mockResolvedValue([JSON.stringify({ id: 1 }), null, JSON.stringify('valor')]);

    await expect(service.getMany(['a', 'b', 'c'])).resolves.toEqual([{ id: 1 }, null, 'valor']);
    expect(redisMock.mget).toHaveBeenCalledWith(['a', 'b', 'c']);
  });

  it('não chama o Redis ao buscar uma lista vazia', async () => {
    await expect(service.getMany([])).resolves.toEqual([]);
    expect(redisMock.mget).not.toHaveBeenCalled();
  });

  it('cria chave com NX e TTL', async () => {
    redisMock.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);

    await expect(service.setNx('lock:chave', 'token', 15)).resolves.toBe(true);
    expect(redisMock.set).toHaveBeenNthCalledWith(1, 'lock:chave', 'token', 'EX', 15, 'NX');

    await expect(service.setNx('lock:chave', 'token', 15)).resolves.toBe(false);
  });

  it('remove a chave apenas quando o valor confere', async () => {
    redisMock.eval.mockResolvedValue(1);

    await service.compareAndDelete('lock:chave', 'token');

    expect(redisMock.eval).toHaveBeenCalledWith(expect.stringContaining('redis.call'), 1, 'lock:chave', 'token');
  });

  it('remove chaves por prefixo usando SCAN em lotes', async () => {
    redisMock.scan.mockResolvedValueOnce(['1', ['a', 'b']]).mockResolvedValueOnce(['0', ['c']]);
    redisMock.del.mockResolvedValue(1);

    await service.deleteByPrefix('shopee:orders');

    expect(redisMock.scan).toHaveBeenNthCalledWith(1, '0', 'MATCH', 'shopee:orders*', 'COUNT', 100);
    expect(redisMock.scan).toHaveBeenNthCalledWith(2, '1', 'MATCH', 'shopee:orders*', 'COUNT', 100);
    expect(redisMock.del).toHaveBeenNthCalledWith(1, 'a', 'b');
    expect(redisMock.del).toHaveBeenNthCalledWith(2, 'c');
  });
});
