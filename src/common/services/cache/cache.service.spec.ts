import { ConfigService } from '@nestjs/config';
import { RedisService } from 'src/database/redis.service';
import { applyCacheJitter, CacheService } from './cache.service';

describe('CacheService', () => {
  let redis: {
    get: jest.Mock;
    getMany: jest.Mock;
    set: jest.Mock;
    setNx: jest.Mock;
    compareAndDelete: jest.Mock;
    deleteByPrefix: jest.Mock;
  };

  function createService(cacheEnabled = true): CacheService {
    return new CacheService(
      { get: jest.fn().mockReturnValue(cacheEnabled) } as unknown as ConfigService,
      redis as unknown as RedisService,
    );
  }

  beforeEach(() => {
    redis = {
      get: jest.fn().mockResolvedValue(null),
      getMany: jest.fn().mockResolvedValue([]),
      set: jest.fn().mockResolvedValue(undefined),
      setNx: jest.fn().mockResolvedValue(true),
      compareAndDelete: jest.fn().mockResolvedValue(undefined),
      deleteByPrefix: jest.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('executa o loader sem tocar no Redis quando o cache está desabilitado', async () => {
    const service = createService(false);
    const loader = jest.fn().mockResolvedValue('valor');

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('valor');

    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('retorna o valor do cache sem executar o loader em caso de hit', async () => {
    redis.get.mockResolvedValue({ id: 1 });
    const loader = jest.fn();
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toEqual({ id: 1 });

    expect(loader).not.toHaveBeenCalled();
    expect(redis.setNx).not.toHaveBeenCalled();
  });

  it('executa o loader em caso de miss, grava no cache e libera o lock', async () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    const loader = jest.fn().mockResolvedValue({ id: 1 });
    const service = createService();

    await expect(service.getOrSet('chave', 300, loader)).resolves.toEqual({ id: 1 });

    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith('chave', { id: 1 }, 300);
    expect(redis.setNx).toHaveBeenCalledWith('chave:lock', expect.any(String), 15);
    expect(redis.compareAndDelete).toHaveBeenCalledWith('chave:lock', expect.any(String));
  });

  it('faz o double-check após adquirir o lock e evita loader duplicado', async () => {
    redis.get.mockResolvedValueOnce(null).mockResolvedValueOnce('carregado por outro');
    const loader = jest.fn();
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('carregado por outro');

    expect(loader).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.compareAndDelete).toHaveBeenCalled();
  });

  it('propaga erro do loader e libera o lock sem gravar valor', async () => {
    const loader = jest.fn().mockRejectedValue(new Error('falha Shopee'));
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).rejects.toThrow('falha Shopee');

    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.compareAndDelete).toHaveBeenCalledWith('chave:lock', expect.any(String));
  });

  it('degrada para o loader quando a leitura do Redis falha', async () => {
    redis.get.mockRejectedValue(new Error('Redis indisponível'));
    const loader = jest.fn().mockResolvedValue('valor');
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('valor');

    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.setNx).not.toHaveBeenCalled();
  });

  it('degrada para o loader quando o Redis falha ao adquirir o lock', async () => {
    redis.setNx.mockRejectedValue(new Error('Redis indisponível'));
    const loader = jest.fn().mockResolvedValue('valor');
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('valor');

    expect(loader).toHaveBeenCalledTimes(1);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('retorna o valor mesmo quando a escrita no Redis falha', async () => {
    redis.set.mockRejectedValue(new Error('Redis indisponível'));
    const loader = jest.fn().mockResolvedValue('valor');
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('valor');
  });

  it('aguarda o valor compartilhado quando outro processo está carregando', async () => {
    redis.get.mockResolvedValueOnce(null).mockResolvedValue('compartilhado');
    redis.setNx.mockResolvedValue(false);
    const loader = jest.fn();
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('compartilhado');

    expect(loader).not.toHaveBeenCalled();
  });

  it('executa o loader quando o lock está ocupado e o valor não aparece', async () => {
    redis.get.mockResolvedValue(null);
    redis.setNx.mockResolvedValue(false);
    const loader = jest.fn().mockResolvedValue('valor');
    const service = createService();

    await expect(service.getOrSet('chave', 60, loader)).resolves.toBe('valor');

    expect(loader).toHaveBeenCalledTimes(1);
  });

  describe('getManyOrSet', () => {
    it('executa o loader em lote sem tocar no Redis quando o cache está desabilitado', async () => {
      const service = createService(false);
      const loader = jest.fn().mockResolvedValue(new Map([['a', 1]]));

      await expect(service.getManyOrSet(['a'], 60, loader)).resolves.toEqual(new Map([['a', 1]]));

      expect(loader).toHaveBeenCalledWith(['a']);
      expect(redis.getMany).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
    });

    it('retorna valores em cache e carrega apenas as chaves ausentes', async () => {
      jest.spyOn(Math, 'random').mockReturnValue(0);
      redis.getMany.mockResolvedValue([{ id: 1 }, null]);
      const loader = jest.fn().mockResolvedValue(new Map([['b', { id: 2 }]]));
      const service = createService();

      const result = await service.getManyOrSet(['a', 'b'], 100, loader);

      expect(loader).toHaveBeenCalledWith(['b']);
      expect([...result]).toEqual([
        ['a', { id: 1 }],
        ['b', { id: 2 }],
      ]);
      expect(redis.set).toHaveBeenCalledTimes(1);
      expect(redis.set).toHaveBeenCalledWith('b', { id: 2 }, 100);
      expect(redis.setNx).toHaveBeenCalledWith(expect.stringContaining('cache:batch:'), expect.any(String), 15);
      expect(redis.compareAndDelete).toHaveBeenCalledWith(expect.stringContaining('cache:batch:'), expect.any(String));
    });

    it('não executa o loader quando todas as chaves estão em cache', async () => {
      redis.getMany.mockResolvedValue([{ id: 1 }, { id: 2 }]);
      const loader = jest.fn();
      const service = createService();

      const result = await service.getManyOrSet(['a', 'b'], 60, loader);

      expect(loader).not.toHaveBeenCalled();
      expect(redis.setNx).not.toHaveBeenCalled();
      expect([...result.keys()]).toEqual(['a', 'b']);
    });

    it('faz o double-check após adquirir o lock e evita loader duplicado', async () => {
      redis.getMany.mockResolvedValueOnce([null, null]).mockResolvedValueOnce([{ id: 1 }, { id: 2 }]);
      const loader = jest.fn();
      const service = createService();

      const result = await service.getManyOrSet(['a', 'b'], 60, loader);

      expect(loader).not.toHaveBeenCalled();
      expect(redis.set).not.toHaveBeenCalled();
      expect([...result.values()]).toEqual([{ id: 1 }, { id: 2 }]);
    });

    it('degrada para o loader em lote quando o MGET falha', async () => {
      redis.getMany.mockRejectedValue(new Error('Redis indisponível'));
      const loader = jest.fn().mockResolvedValue(new Map([['a', 1]]));
      const service = createService();

      await expect(service.getManyOrSet(['a', 'b'], 60, loader)).resolves.toEqual(new Map([['a', 1]]));

      expect(loader).toHaveBeenCalledWith(['a', 'b']);
      expect(redis.setNx).not.toHaveBeenCalled();
    });

    it('propaga erro do loader em lote e libera o lock', async () => {
      redis.getMany.mockResolvedValue([null]);
      const loader = jest.fn().mockRejectedValue(new Error('falha Shopee'));
      const service = createService();

      await expect(service.getManyOrSet(['a'], 60, loader)).rejects.toThrow('falha Shopee');

      expect(redis.set).not.toHaveBeenCalled();
      expect(redis.compareAndDelete).toHaveBeenCalledWith(expect.stringContaining('cache:batch:'), expect.any(String));
    });

    it('aguarda o valor compartilhado quando outro processo está carregando em lote', async () => {
      redis.getMany.mockResolvedValueOnce([null, null]).mockResolvedValue([{ id: 1 }, { id: 2 }]);
      redis.setNx.mockResolvedValue(false);
      const loader = jest.fn();
      const service = createService();

      const result = await service.getManyOrSet(['a', 'b'], 60, loader);

      expect(loader).not.toHaveBeenCalled();
      expect([...result.values()]).toEqual([{ id: 1 }, { id: 2 }]);
    });
  });

  describe('invalidateByPrefix', () => {
    it('remove as chaves com o prefixo informado', async () => {
      const service = createService();

      await service.invalidateByPrefix('orders:report:v1:shop-1:');

      expect(redis.deleteByPrefix).toHaveBeenCalledWith('orders:report:v1:shop-1:');
    });

    it('não toca no Redis quando o cache está desabilitado', async () => {
      const service = createService(false);

      await service.invalidateByPrefix('orders:report:v1:shop-1:');

      expect(redis.deleteByPrefix).not.toHaveBeenCalled();
    });

    it('não propaga falhas do Redis', async () => {
      redis.deleteByPrefix.mockRejectedValue(new Error('Redis indisponível'));
      const service = createService();

      await expect(service.invalidateByPrefix('orders:report:v1:shop-1:')).resolves.toBeUndefined();
    });
  });

  it('nunca reduz o TTL ao aplicar jitter', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(applyCacheJitter(300)).toBe(300);

    jest.spyOn(Math, 'random').mockReturnValue(0.999);
    expect(applyCacheJitter(300)).toBeGreaterThanOrEqual(300);
    expect(applyCacheJitter(300)).toBeLessThanOrEqual(330);
  });
});
