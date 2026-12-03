import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

vi.mock('../../../frontend/src/api/hike_api', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        default: {
            ...actual.default,
            getWardenOverdueHikes: vi.fn(),
            getOverdueHikeDetail: vi.fn(),
        },
    };
});

vi.mock('../../../frontend/src/api/auth_api', () => ({
    default: {
        getCurrentUser: vi.fn(),
        login: vi.fn(),
        logout: vi.fn(),
        register: vi.fn(),
        changePassword: vi.fn(),
        resetPassword: vi.fn(),
        confirmPasswordReset: vi.fn(),
    },
}));

import hikeAPI from '../../../frontend/src/api/hike_api';
import authAPI from '../../../frontend/src/api/auth_api';
import { EmergencyDetailsPage } from '../../../frontend/src/pages/EmergencyDetailsPage';
import { App } from '../../../frontend/src/App';

const { default: realHikeAPI } = await vi.importActual(
    '../../../frontend/src/api/hike_api'
);

const SERVER_URL = 'http://localhost:3001';

function mockResponse({ ok = true, status = 200, body = {} } = {}) {
    return {
        ok,
        status,
        json: vi.fn().mockResolvedValue(body),
    };
}

const overdueSummary = {
    hikeId: 1,
    destination: 'Monte Viso',
    scheduledDeparture: '2027-07-15T08:00:00.000Z',
    expectedArrival: '2027-07-15T15:00:00.000Z',
    partySize: 4,
    alertNumber: 2,
    totalAlerts: 3,
    lastAlertAt: '2027-07-15T18:00:00.000Z',
    hiker: {
        userId: 10,
        name: 'Mario Rossi',
    },
};

const overdueDetail = {
    ...overdueSummary,
    route: 'Trail from Pian del Re',
    passages: ['Lago Fiorenza', 'Passo Giacoletti'],
    members: [
        { name: 'Luca Verdi', phone: '+393331111111' },
        { name: 'Sara Neri', phone: null },
    ],
    hiker: {
        userId: 10,
        name: 'Mario Rossi',
        email: 'mario@example.com',
        phone: '+393330000000',
        emergencyContact: 'Anna Rossi: +393339999999',
        notes: 'Experienced alpinist',
    },
    alerts: [
        {
            alertNumber: 1,
            createdAt: '2027-07-15T17:00:00.000Z',
            emailSentAt: '2027-07-15T17:01:00.000Z',
        },
        {
            alertNumber: 2,
            createdAt: '2027-07-15T18:00:00.000Z',
            emailSentAt: null,
        },
    ],
};

let fetchMock;

beforeEach(() => {
    vi.clearAllMocks();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    hikeAPI.getWardenOverdueHikes.mockResolvedValue([overdueSummary]);
    hikeAPI.getOverdueHikeDetail.mockResolvedValue(overdueDetail);
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

// ============================================================
// WARDEN OVERDUE HIKES API
// ============================================================

describe('Warden overdue hikes API', () => {
    it('fetches the list of overdue hikes with credentials', async () => {
        fetchMock.mockResolvedValueOnce(mockResponse({ body: [overdueSummary] }));

        await expect(realHikeAPI.getWardenOverdueHikes()).resolves.toEqual([overdueSummary]);
        expect(fetchMock).toHaveBeenCalledWith(`${SERVER_URL}/api/hikes/overdue`, {
            method: 'GET',
            credentials: 'include',
        });
    });

    it.each([
        [401, 'Please log in to view overdue hikes.'],
        [403, 'Only wardens can access emergency details.'],
        [500, 'A server error occurred while loading overdue hikes. Please try again.'],
        [400, 'Unable to load overdue hikes. Please try again.'],
    ])('handles HTTP %i when loading overdue hikes', async (status, expectedMessage) => {
        fetchMock.mockResolvedValueOnce(mockResponse({ ok: false, status }));

        await expect(realHikeAPI.getWardenOverdueHikes()).rejects.toThrow(expectedMessage);
    });

    it('fetches emergency details for a specific hike with credentials', async () => {
        fetchMock.mockResolvedValueOnce(mockResponse({ body: overdueDetail }));

        await expect(realHikeAPI.getOverdueHikeDetail(1)).resolves.toEqual(overdueDetail);
        expect(fetchMock).toHaveBeenCalledWith(`${SERVER_URL}/api/hikes/1`, {
            method: 'GET',
            credentials: 'include',
        });
    });

    it.each([
        [400, 'Invalid hike identifier.'],
        [401, 'Please log in to view emergency details.'],
        [403, 'Only wardens can access emergency details.'],
        [404, 'This hike could not be found.'],
        [409, 'This hike is no longer overdue. Refresh the list.'],
        [502, 'A server error occurred while loading emergency details. Please try again.'],
    ])('handles HTTP %i when loading hike details', async (status, expectedMessage) => {
        fetchMock.mockResolvedValueOnce(mockResponse({ ok: false, status }));

        await expect(realHikeAPI.getOverdueHikeDetail(1)).rejects.toThrow(expectedMessage);
    });
});

// ============================================================
// EMERGENCY DETAILS PAGE
// ============================================================

describe('EmergencyDetailsPage', () => {
    it('loads and summarizes overdue hikes with alert status', async () => {
        hikeAPI.getWardenOverdueHikes.mockResolvedValueOnce([
            overdueSummary,
            {
                ...overdueSummary,
                hikeId: 2,
                destination: 'Pian del Re',
                partySize: 1,
                alertNumber: 0,
                lastAlertAt: null,
                hiker: { userId: 11, name: 'Giulia Bianchi' },
            },
        ]);

        render(<EmergencyDetailsPage />);

        expect(await screen.findByText('Mario Rossi')).toBeInTheDocument();
        expect(screen.getByText('Giulia Bianchi')).toBeInTheDocument();
        expect(screen.getByText('2 of 3 alerts')).toBeInTheDocument();
        expect(screen.getByText('No alerts yet')).toBeInTheDocument();
    });

    it('displays an empty state when no parties are overdue', async () => {
        hikeAPI.getWardenOverdueHikes.mockResolvedValueOnce([]);

        render(<EmergencyDetailsPage />);

        expect(await screen.findByText('No overdue hikes')).toBeInTheDocument();
    });

    it('displays an error message if loading the list fails', async () => {
        hikeAPI.getWardenOverdueHikes.mockRejectedValueOnce(new Error('Only wardens can access emergency details.'));

        render(<EmergencyDetailsPage />);

        expect(await screen.findByRole('alert')).toHaveTextContent('Only wardens can access emergency details.');
    });

    it('loads full route, party members, emergency contact and alert history when expanded', async () => {
        const user = userEvent.setup();
        render(<EmergencyDetailsPage />);

        await screen.findByText('Mario Rossi');
        expect(hikeAPI.getOverdueHikeDetail).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: /view emergency details/i }));

        expect(await screen.findByText('Trail from Pian del Re')).toBeInTheDocument();
        expect(hikeAPI.getOverdueHikeDetail).toHaveBeenCalledWith(1);

        // Route passages
        expect(screen.getByText('Lago Fiorenza')).toBeInTheDocument();
        expect(screen.getByText('Passo Giacoletti')).toBeInTheDocument();

        // Party leader + partial party members warning (4 hikers, 1 leader + 2 members provided)
        expect(screen.getByText('+393330000000')).toBeInTheDocument();
        expect(screen.getByText('Luca Verdi')).toBeInTheDocument();
        expect(screen.getByText('Sara Neri')).toBeInTheDocument();
        expect(screen.getByText(/Details are not available for all party members/i)).toBeInTheDocument();

        // Emergency contact & notes
        expect(screen.getByText('Anna Rossi: +393339999999')).toBeInTheDocument();
        expect(screen.getByText('Experienced alpinist')).toBeInTheDocument();

        // Alert history
        expect(screen.getByText('Email sent')).toBeInTheDocument();
        expect(screen.getByText('Email not sent yet')).toBeInTheDocument();
    });

    it('shows fallback messages when optional details, members, or alerts are missing', async () => {
        const user = userEvent.setup();
        hikeAPI.getOverdueHikeDetail.mockResolvedValueOnce({
            ...overdueSummary,
            partySize: 2,
            route: 'Normal route',
            passages: [],
            members: [],
            alertNumber: 0,
            totalAlerts: 3,
            alerts: [],
            hiker: {
                userId: 10,
                name: 'Mario Rossi',
                email: 'mario@example.com',
                phone: null,
                emergencyContact: null,
                notes: null,
            },
        });

        render(<EmergencyDetailsPage />);
        await screen.findByText('Mario Rossi');

        await user.click(screen.getByRole('button', { name: /view emergency details/i }));

        expect(await screen.findByText('No intermediate passage points.')).toBeInTheDocument();
        expect(screen.getByText('No party member details provided.')).toBeInTheDocument();
        expect(screen.getByText('No alerts have been raised for this hike yet.')).toBeInTheDocument();
    });

    it('allows retrying when loading hike details fails', async () => {
        const user = userEvent.setup();
        hikeAPI.getOverdueHikeDetail
            .mockRejectedValueOnce(new Error('Temporary failure'))
            .mockResolvedValueOnce(overdueDetail);

        render(<EmergencyDetailsPage />);
        await screen.findByText('Mario Rossi');

        await user.click(screen.getByRole('button', { name: /view emergency details/i }));

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Temporary failure');

        await user.click(within(alert).getByRole('button', { name: /try again/i }));

        expect(await screen.findByText('Trail from Pian del Re')).toBeInTheDocument();
        expect(hikeAPI.getOverdueHikeDetail).toHaveBeenCalledTimes(2);
    });

    it('refreshes the list and collapses any open details', async () => {
        const user = userEvent.setup();
        render(<EmergencyDetailsPage />);
        await screen.findByText('Mario Rossi');

        await user.click(screen.getByRole('button', { name: /view emergency details/i }));
        expect(await screen.findByText('Trail from Pian del Re')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /refresh/i }));

        await screen.findByText('Mario Rossi');
        expect(hikeAPI.getWardenOverdueHikes).toHaveBeenCalledTimes(2);
        expect(screen.queryByText('Trail from Pian del Re')).not.toBeInTheDocument();
    });
});

// ============================================================
// ROUTE AUTHORIZATION IN APP
// ============================================================

describe('App routing for /warden/emergency-details', () => {
    const renderAppAt = (initialEntry) =>
        render(
            <MemoryRouter initialEntries={[initialEntry]}>
                <App />
            </MemoryRouter>
        );

    it('redirects unauthenticated users to login', async () => {
        authAPI.getCurrentUser.mockResolvedValueOnce(null);

        renderAppAt('/warden/emergency-details');

        expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    });

    it('redirects non-warden users (employee or hiker) away from emergency details', async () => {
        authAPI.getCurrentUser.mockResolvedValueOnce({
            user_id: 2,
            name: 'Carl Smith',
            role: 'employee',
        });

        renderAppAt('/warden/emergency-details');

        expect(await screen.findByRole('heading', { name: /Mountain Hut/i })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Emergency details' })).not.toBeInTheDocument();
    });

    it('renders EmergencyDetailsPage for an authenticated warden', async () => {
        authAPI.getCurrentUser.mockResolvedValueOnce({
            user_id: 1,
            name: 'Julia White',
            role: 'warden',
        });

        renderAppAt('/warden/emergency-details');

        expect(await screen.findByRole('heading', { name: 'Emergency details' })).toBeInTheDocument();
        expect(await screen.findByText('Mario Rossi')).toBeInTheDocument();
    });
});