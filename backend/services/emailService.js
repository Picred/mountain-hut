import nodemailer from 'nodemailer';
import { sanitizeLog } from '../utils/validator.js';

// variables already set in the environment (.env) are not overwritten
try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  /* empty */
}

let transporter;

/**
 * creates the transporter the first time it is needed
 *
 * with MAIL_USER and MAIL_PASS set it connects to the SMTP server (by default Gmail)
 * without them no email is sent, the message is printed in the console
 */
const getTransporter = () => {
  if (transporter) return transporter;

  const { MAIL_HOST, MAIL_PORT, MAIL_USER, MAIL_PASS } = process.env;

  if (MAIL_USER && MAIL_PASS) {
    const port = Number(MAIL_PORT) || 465;
    const smtpConfig = {
      host: MAIL_HOST || 'smtp.gmail.com',
      port,
      secure: true,
      requireTLS: true,
      auth: { user: MAIL_USER, pass: MAIL_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    };
    transporter = nodemailer.createTransport(smtpConfig); // NOSONAR
  } else {
    const consoleConfig = {
      streamTransport: true,
      buffer: true,
      newline: 'unix',
    };
    transporter = nodemailer.createTransport(consoleConfig); // NOSONAR
  }

  return transporter;
};

/**
 * sends an email, rejects if the SMTP server refuses it or is unreachable
 */
export const sendEmail = async ({ to, subject, text, html }) => {
  const from =
    process.env.MAIL_FROM ||
    `Mountain Hut <${process.env.MAIL_USER || 'no-reply@mountainhut.local'}>`;

  const info = await getTransporter().sendMail({ from, to, subject, text, html });

  if (info.message) {
    // console mode
    console.log(
      `[mail] SMTP is not configured, email NOT sent.\nTo: ${sanitizeLog(to)}\nSubject: ${sanitizeLog(subject)}\n\n${sanitizeLog(text)}\n`,
    );
  } else {
    console.log(`[mail] email sent to ${sanitizeLog(to)} (${sanitizeLog(info.messageId)})`);
  }

  return info;
};
