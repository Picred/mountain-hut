import { Router } from 'express';

import ensureRole from '../middlewares/role-middleware.js';
import {
    registerHike,
    listHikeTemplates,
    listActiveHikes,
    listMissingHikes,
    confirmArrival,
    listHikersHikes,
    listLateHikes,
    listReturnedMissingHikes,
    updateParty,
    modifyHike
} from '../services/hikeService.js';

const router = Router();

/**
 * GET /api/hikes/active
 *
 * Allows an employee to view all hikers currently registered as being on a hike, ordered by expected return time.
 * For a warden the overdue hikes (2 hours after the expected return time) also have party, emergency
 * information and alert history.
 */
router.get('/active', ensureRole('employee'), async (req, res) => {
    const hikes = await listActiveHikes({ withEmergencyDetails: req.user.role === 'warden' });

    return res.status(200).json(hikes);
});

/**
 * GET /api/hikes/missing
 *
 * Allows an employee to see the hikers considered missing (not back 2 hours after the expected
 * return time), with the number of the last alert sent. The web application asks for it to show the pop-up.
 */
router.get('/missing', ensureRole('employee'), async (req, res) => {
    const hikes = await listMissingHikes();

    return res.status(200).json(hikes);
});

/**
 * GET /api/hikes/returned
 *
 * Allows an employee to see the hikers considered missing who confirmed the safe arrival
 * in the last 24 hours. The web application asks for it to show the pop-up.
 */
router.get('/returned', ensureRole('employee'), async (req, res) => {
    const hikes = await listReturnedMissingHikes();

    return res.status(200).json(hikes);
});

/**
 * GET /api/hikes/templates
 *
 * Allows a hiker to see the predefined hikes (name, destination, route and passage points),
 * to choose one of them and fill in the form of a new hike.
 * It is declared before GET /:hikeId, which would take "templates" as an id.
 */
router.get('/templates', ensureRole('hiker'), async (req, res) => {
    const templates = await listHikeTemplates();

    return res.status(200).json(templates);
});

/**
 * POST /api/hikes
 *
 * Allows an authenticated hiker to register a planned hike.
 */
router.post('/', ensureRole('hiker'), async (req, res) => {
    const hike = await registerHike(req.user.user_id, req.body);

    return res.status(201).json(hike);
});

/**
 * PUT /api/hikes/:hikeId/confirm-arrival
 *
 */

router.put('/:hikeId/confirm-arrival', ensureRole('hiker'), async (req, res) => {
    const confirmed = await confirmArrival(req.user.user_id, req.params.hikeId);
    return res.status(200).json(confirmed);
});

/**
 * PUT /api/hikes/:hikeId/party
 *
 * Allows a hiker to change the party (size and members) of their hike until it starts (MH-23).
 */
router.put('/:hikeId/party', ensureRole('hiker'), async (req, res) => {
    const hike = await updateParty(req.user.user_id, req.params.hikeId, req.body);

    return res.status(200).json(hike);
});

/**
 * GET /api/hikes
 */

router.get('/', ensureRole('hiker'), async (req, res) => {
    const hikes = await listHikersHikes(req.user.user_id);

    return res.status(200).json(hikes);
});

/**
 * GET /api/hikes/late
 *
 * Allows a hiker to see their hikes whose expected return time has passed by more than
 * 30 minutes without the safe arrival confirmed. The web application asks for it to show the pop-up.
 */
router.get('/late', ensureRole('hiker'), async (req, res) => {
    const hikes = await listLateHikes(req.user.user_id);

    return res.status(200).json(hikes);
});

/**
 * PATCH /api/hikes/:hikeId
 *
 * Allows a hiker to change destination, route, passage points and times of their hike until
 * it is completed (US19). Only the fields given are changed. Returns the updated hike.
 */
router.patch('/:hikeId', ensureRole('hiker'), async (req, res) => {
    const { destination, route, passages, scheduledDeparture, expectedArrival } = req.body ?? {};

    const hike = await modifyHike(
        req.user.user_id,
        req.params.hikeId,
        destination,
        route,
        passages,
        scheduledDeparture,
        expectedArrival,
    );

    return res.status(200).json(hike);
});

export default router;
