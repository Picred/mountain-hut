import { Router } from 'express';

import ensureRole from '../middlewares/role-middleware.js';
import { registerHike, listHikeTemplates, listActiveHikes, listMissingHikes, confirmArrival, listHikersHikes,
         listOverdueHikes, getOverdueHike, listLateHikes, listReturnedMissingHikes, updateParty } from '../services/hikeService.js';

const router = Router();

/**
 * GET /api/hikes/active
 *
 * Allows an employee to view all hikers currently registered as being on a hike, ordered by expected return time.
 */
router.get('/active', ensureRole('employee'), async (req, res) => {
    const hikes = await listActiveHikes();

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

router.put('/:hikeId/confirm-arrival',ensureRole('hiker'), async (req,res) => {
    const confirmed = await confirmArrival(
            req.user.user_id,
            req.params.hikeId
        );
    return res.status(200).json(confirmed);
})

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

router.get('/', ensureRole('hiker'), async(req,res) => {
    const hikes = await listHikersHikes(req.user.user_id)

    return res.status(200).json(hikes);
})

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
 * GET /api/hikes/overdue
 *
 * Allows the warden to see the overdue hikes (2 hours after the expected return
 * time, as missing in MH-24, with or without alerts), to open their details.
 */
router.get('/overdue', ensureRole('warden'), async (req, res) => {
    const hikes = await listOverdueHikes();

    return res.status(200).json(hikes);
});

/**
 * GET /api/hikes/:hikeId
 *
 * Allows the warden to see route, party, emergency information and alerts of an overdue hike.
 */
router.get('/:hikeId', ensureRole('warden'), async (req, res) => {
    const hike = await getOverdueHike(req.params.hikeId);

    return res.status(200).json(hike);
});

export default router;