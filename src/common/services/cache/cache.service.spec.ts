import { ConfigService } from '@nestjs/config';
import { RedisService } from 'src/database/redis.service';
import { applyCacheJitter, CacheService } from './cache.service';

describe('CacheService', () => {
  let redis: {
    get: jest.Mock;
    set: jest.Mock;
    setNx: jest.Mock;
    compareAndDelete: jest.Mock;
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
      set: jest.fn().mockResolvedValue(undefined),
      setNx: jest.fn().mockResolvedValue(true),
      compareAndDelete: jest.fn().mockResolvedValue(undefined),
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

  it('nunca reduz o TTL ao aplicar jitter', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(applyCacheJitter(300)).toBe(300);

    jest.spyOn(Math, 'random').mockReturnValue(0.999);
    expect(applyCacheJitter(300)).toBeGreaterThanOrEqual(300);
    expect(applyCacheJitter(300)).toBeLessThanOrEqual(330);
  });
});
