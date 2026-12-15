import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import session from 'express-session';
import passport from 'passport';
import helmet from 'helmet';

import authenticationRoutes from './api/authenticationRoutes.js';
import slotRoutes from './api/slotRoutes.js';
import reservationRoutes from './api/reservationRoutes.js';
import hikerReservationsRoute from './api/hikerReservationsRoute.js';
import hikerRoutes from './api/hikerRoutes.js';
import hikeRoutes from './api/hikeRoutes.js';

import { errorHandler } from './utils/errorHandler.js';
import capacityRoutes from './api/capacityRoutes.js';
import blockUntilPasswordChanged from './middlewares/changePassword-middleware.js';
import { startMissingHikeJob } from './services/missingHikeJob.js';
import { startWaitingListJob } from './services/waitingListJob.js';

const app = express();
const PORT = process.env.PORT || 3001;

// Content-Security-Policy headers
app.use(helmet());

// Log incoming HTTP requests.
app.use(morgan('dev'));

// Allow requests from the frontend.
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    credentials: true,
  }),
);

// Parse incoming JSON request bodies.
app.use(express.json());

app.use(
  session({
    name: 'sid',
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure:
        process.env.COOKIE_SECURE !== undefined
          ? process.env.COOKIE_SECURE === 'true'
          : process.env.NODE_ENV === 'production',
    },
  }),
);

//
app.set('trust proxy', 1);

app.use(passport.initialize());
app.use(passport.session());

// Global middleware
app.use(blockUntilPasswordChanged);

// API routes.
app.use(authenticationRoutes);
app.use('/api/slots', slotRoutes);
app.use('/api/reservations', reservationRoutes);
app.use('/api', hikerReservationsRoute);
app.use('/api/hikers', hikerRoutes);
app.use(capacityRoutes);
app.use('/api/hikes', hikeRoutes);

// Centralized error handler (must be registered after the routes).
app.use(errorHandler);

// Start the HTTP server.
app.listen(PORT, () => {
  console.log(`Mountain Hut backend running on http://localhost:${PORT}`);

  // Alerts for the hikers who have not recorded the end of the hike.
  startMissingHikeJob();

  // Offers of the waiting list: expiry, start of the slot, emails.
  startWaitingListJob();
});
