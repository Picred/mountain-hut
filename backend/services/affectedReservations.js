import BadRequestError from '../models/errors/BadRequestError.js';
import { listAffectedReservationsBySlotId } from "../models/dao/slotDAO.js"
import { isId } from '../utils/validator.js';

export const getAffectedReservations = async (slotId) => {
    if (!isId(slotId)) throw new BadRequestError('INVALID_INPUT');

    return await listAffectedReservationsBySlotId(slotId);
}