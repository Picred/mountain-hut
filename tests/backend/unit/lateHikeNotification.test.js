import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../backend/models/dao/hikeDAO.js', () => ({
    getLateHikesToNotify: vi.fn(),
    markLateEmailSent: vi.fn(),
}));

vi.mock('../../../backend/services/emailService.js', () => ({
    sendEmail: vi.fn(),
}));

import {
    buildLateHikeEmail,
    notifyLateHikers,
} from '../../../backend/services/lateHikeNotification.js';

const NOW = new Date('2028-06-10T12:00:00.000Z');
const NOW_ISO = NOW.toISOString();

const sampleHike = {
    hikeId: 10,
    hikerName: 'Mario Rossi',
    hikerEmail: 'mario@example.com',
    destination: 'Monte Viso',
    route: 'Pian del Re - Summit',
    expectedArrival: '2028-06-10T11:00:00.000Z',
};

const anotherHike = {
    hikeId: 11,
    hikerName: 'Anna Verdi',
    hikerEmail: 'anna@example.com',
    destination: 'Monte Rosa',
    route: 'Normal route',
    expectedArrival: '2028-06-10T10:00:00.000Z',
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('MISSING_HIKE_TIME_SCALE', '1');
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('lateHikeNotification', () => {

    // ---------------------------------------------------------
    // buildLateHikeEmail
    // ---------------------------------------------------------

    describe('buildLateHikeEmail', () => {

        it('includes the hike destination in the email subject', () => {
            const { subject } = buildLateHikeEmail(sampleHike);

            expect(subject).toContain(sampleHike.destination);
            expect(subject).toContain('Late return');
        });

        it('includes the hiker name and hike details in both email formats', () => {
            const { text, html } = buildLateHikeEmail(sampleHike);

            for (const body of [text, html]) {
                expect(body).toContain(sampleHike.hikerName);
                expect(body).toContain(sampleHike.destination);
                expect(body).toContain(sampleHike.route);
                expect(body).toContain('Expected return');
            }
        });

        it('explains that the expected return time has passed by more than 30 minutes', () => {
            const { text, html } = buildLateHikeEmail(sampleHike);

            expect(text).toContain('more than 30 minutes');
            expect(html).toContain('more than 30 minutes');
        });

        it('asks the hiker to confirm their safe arrival', () => {
            const { text, html } = buildLateHikeEmail(sampleHike);

            expect(text).toContain('confirm your safe arrival');
            expect(html).toContain('confirm your safe arrival');
        });

        it('informs the hiker that an alert will be raised after 2 hours', () => {
            const { text, html } = buildLateHikeEmail(sampleHike);

            expect(text).toContain('raise an alert 2 hours');
            expect(html).toContain('raise an alert 2 hours');
        });

        it('escapes special characters in the HTML email', () => {
            const hike = {
                ...sampleHike,
                hikerName: 'Mario & Anna',
                destination: '<Monte Viso>',
                route: '<script>alert(1)</script>',
            };

            const { text, html } = buildLateHikeEmail(hike);

            expect(html).toContain('Mario &amp; Anna');
            expect(html).toContain('&lt;Monte Viso&gt;');
            expect(html).toContain(
                '&lt;script&gt;alert(1)&lt;/script&gt;'
            );
            expect(html).not.toContain('<script>');

            expect(text).toContain(hike.hikerName);
            expect(text).toContain(hike.destination);
            expect(text).toContain(hike.route);
        });
    });

    // ---------------------------------------------------------
    // notifyLateHikers
    // ---------------------------------------------------------

    describe('notifyLateHikers', () => {

        let deps;

        beforeEach(() => {
            deps = {
                getLateHikesToNotify: vi.fn().mockResolvedValue([]),
                sendEmail: vi.fn().mockResolvedValue(undefined),
                markLateEmailSent: vi.fn().mockResolvedValue(undefined),
            };

            vi.spyOn(console, 'error').mockImplementation(() => { });
        });

        it('does not send emails when there are no late hikes to notify', async () => {
            await notifyLateHikers(NOW, deps);

            expect(deps.sendEmail).not.toHaveBeenCalled();
            expect(deps.markLateEmailSent).not.toHaveBeenCalled();
        });

        it.each([
            ['1', '2028-06-10T11:30:00.000Z'],
            ['60', '2028-06-10T11:59:30.000Z'],
        ])(
            'retrieves late hikes using the correct cutoff with time scale %s',
            async (scale, expectedCutoff) => {
                vi.stubEnv('MISSING_HIKE_TIME_SCALE', scale);

                await notifyLateHikers(NOW, deps);

                expect(deps.getLateHikesToNotify)
                    .toHaveBeenCalledWith(expectedCutoff);
            }
        );

        it('sends the late notice to the correct hiker', async () => {
            deps.getLateHikesToNotify.mockResolvedValue([sampleHike]);

            await notifyLateHikers(NOW, deps);

            expect(deps.sendEmail).toHaveBeenCalledTimes(1);
            expect(deps.sendEmail).toHaveBeenCalledWith(
                expect.objectContaining({
                    to: sampleHike.hikerEmail,
                    subject: expect.stringContaining(
                        sampleHike.destination
                    ),
                    text: expect.stringContaining(
                        'confirm your safe arrival'
                    ),
                    html: expect.stringContaining(
                        'confirm your safe arrival'
                    ),
                })
            );
        });

        it('marks the late notice as sent after a successful email', async () => {
            deps.getLateHikesToNotify.mockResolvedValue([sampleHike]);

            await notifyLateHikers(NOW, deps);

            expect(deps.markLateEmailSent).toHaveBeenCalledTimes(1);
            expect(deps.markLateEmailSent).toHaveBeenCalledWith(
                sampleHike.hikeId,
                NOW_ISO
            );
        });

        it('notifies all hikers with pending late notices', async () => {
            deps.getLateHikesToNotify.mockResolvedValue([
                sampleHike,
                anotherHike,
            ]);

            await notifyLateHikers(NOW, deps);

            expect(deps.sendEmail).toHaveBeenCalledTimes(2);

            expect(deps.sendEmail).toHaveBeenCalledWith(
                expect.objectContaining({
                    to: sampleHike.hikerEmail,
                })
            );

            expect(deps.sendEmail).toHaveBeenCalledWith(
                expect.objectContaining({
                    to: anotherHike.hikerEmail,
                })
            );

            expect(deps.markLateEmailSent).toHaveBeenCalledTimes(2);
            expect(deps.markLateEmailSent).toHaveBeenCalledWith(
                sampleHike.hikeId,
                NOW_ISO
            );
            expect(deps.markLateEmailSent).toHaveBeenCalledWith(
                anotherHike.hikeId,
                NOW_ISO
            );
        });

        it('does not mark a late notice as sent when the email fails', async () => {
            deps.getLateHikesToNotify.mockResolvedValue([sampleHike]);
            deps.sendEmail.mockRejectedValue(new Error('SMTP failure'));

            await notifyLateHikers(NOW, deps);

            expect(deps.markLateEmailSent).not.toHaveBeenCalled();
        });

        it('continues notifying other hikers when one email fails', async () => {
            deps.getLateHikesToNotify.mockResolvedValue([
                sampleHike,
                anotherHike,
            ]);

            deps.sendEmail.mockRejectedValueOnce(
                new Error('SMTP failure')
            );

            await notifyLateHikers(NOW, deps);

            expect(deps.sendEmail).toHaveBeenCalledTimes(2);
            expect(deps.markLateEmailSent).toHaveBeenCalledTimes(1);

            expect(deps.markLateEmailSent).not.toHaveBeenCalledWith(
                sampleHike.hikeId,
                NOW_ISO
            );

            expect(deps.markLateEmailSent).toHaveBeenCalledWith(
                anotherHike.hikeId,
                NOW_ISO
            );
        });

        it('continues notifying other hikers when marking a notice as sent fails', async () => {
            deps.getLateHikesToNotify.mockResolvedValue([
                sampleHike,
                anotherHike,
            ]);

            deps.markLateEmailSent.mockRejectedValueOnce(
                new Error('Database failure')
            );

            await notifyLateHikers(NOW, deps);

            expect(deps.sendEmail).toHaveBeenCalledTimes(2);
            expect(deps.markLateEmailSent).toHaveBeenCalledTimes(2);

            expect(deps.markLateEmailSent).toHaveBeenCalledWith(
                anotherHike.hikeId,
                NOW_ISO
            );
        });

        it('propagates an error when retrieving late hikes fails', async () => {
            deps.getLateHikesToNotify.mockRejectedValue(
                new Error('Database failure')
            );

            await expect(notifyLateHikers(NOW, deps))
                .rejects.toThrow('Database failure');

            expect(deps.sendEmail).not.toHaveBeenCalled();
            expect(deps.markLateEmailSent).not.toHaveBeenCalled();
        });
    });
});