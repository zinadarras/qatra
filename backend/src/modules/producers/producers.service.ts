import { withProducerTx } from '../../db/tx.js';
import { Errors } from '../../shared/errors.js';
import { producersRepository, type MeDto } from './producers.repository.js';

export const producersService = {
  async me(producerId: string): Promise<MeDto> {
    const me = await withProducerTx(producerId, (db) => producersRepository.me(db, producerId));
    if (!me) throw Errors.unauthenticated();
    return me;
  },
};
