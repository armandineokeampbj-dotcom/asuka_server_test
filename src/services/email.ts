/**
 * Service d'envoi d'email via Brevo
 *
 * Fournit des fonctionnalités pour envoyer des OTP et autres emails
 * Utilise l'API Transactional Email de Brevo via REST
 */

import axios from 'axios';
import env from '../config';
import { logAuthEvent, logAuthSuccess, logAuthError } from './logger';

// ============================================================================
// CONFIGURATION BREVO
// ============================================================================

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

function initBrevoClient(): typeof axios {
  if (!env.BREVO_API_KEY) {
    throw new Error('BREVO_API_KEY is not configured');
  }

  console.log('✅ Brevo email client initialized');
  return axios;
}

// ============================================================================
// INTERFACES
// ============================================================================

export interface SendEmailOTPOptions {
  email: string;
  otp: string;
  language?: 'fr' | 'en';
  expirationMinutes?: number;
}

export interface SendValidationEmailOptions {
  email: string;
  validationLink: string;
  firstName?: string;
  language?: 'fr' | 'en';
}

export interface SendPasswordResetEmailOptions {
  email: string;
  resetLink: string;
  firstName?: string;
  language?: 'fr' | 'en';
}

export interface SendEmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
  sentAt?: Date;
}

// ============================================================================
// GÉNÉRATEURS DE CONTENU
// ============================================================================

/**
 * Génère le sujet de l'email selon la langue
 */
function generateEmailSubject(language: 'fr' | 'en' = 'fr'): string {
  return language === 'en' ? 'Your Asuka Verification Code' : 'Votre code de vérification Asuka';
}

/**
 * Génère le contenu HTML du email OTP
 */
function generateEmailHTML(otp: string, language: 'fr' | 'en' = 'fr', expirationMinutes: number = 10): string {
  const isFrench = language === 'fr';

  const title = isFrench ? 'Vérification de votre email' : 'Email Verification';
  const greeting = isFrench ? 'Bonjour,' : 'Hello,';
  const instructions = isFrench
    ? 'Utilisez ce code pour vérifier votre adresse email'
    : 'Use this code to verify your email address';
  const validity = isFrench ? `Valide pendant ${expirationMinutes} minutes` : `Valid for ${expirationMinutes} minutes`;
  const warning = isFrench
    ? 'Ne partagez jamais ce code avec quiconque'
    : 'Never share this code with anyone';
  const footerText = isFrench
    ? 'Si vous n\'avez pas demandé ce code, ignorez cet email'
    : 'If you did not request this code, please ignore this email';

  return `
    <!DOCTYPE html>
    <html lang="${language === 'fr' ? 'fr' : 'en'}">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
          background: #f5f5f5;
          margin: 0;
          padding: 20px;
        }
        .container {
          max-width: 600px;
          margin: 0 auto;
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
          overflow: hidden;
        }
        .header {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          padding: 30px 20px;
          text-align: center;
        }
        .header h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 600;
        }
        .content {
          padding: 40px 20px;
          text-align: center;
        }
        .greeting {
          font-size: 16px;
          color: #333;
          margin-bottom: 20px;
        }
        .instructions {
          font-size: 14px;
          color: #666;
          margin-bottom: 30px;
          line-height: 1.5;
        }
        .otp-box {
          background: #f9f9f9;
          border: 2px solid #667eea;
          border-radius: 8px;
          padding: 20px;
          margin: 30px 0;
        }
        .otp-code {
          font-size: 36px;
          font-weight: 700;
          color: #667eea;
          letter-spacing: 2px;
          font-family: 'Courier New', monospace;
          margin: 0;
        }
        .validity {
          font-size: 13px;
          color: #999;
          margin-top: 15px;
        }
        .warning {
          background: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 15px;
          margin: 30px 0;
          text-align: left;
          border-radius: 4px;
          font-size: 13px;
          color: #856404;
        }
        .footer {
          background: #f9f9f9;
          padding: 20px;
          text-align: center;
          font-size: 12px;
          color: #999;
          border-top: 1px solid #eee;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>${title}</h1>
        </div>
        
        <div class="content">
          <p class="greeting">${greeting}</p>
          <p class="instructions">${instructions}</p>
          
          <div class="otp-box">
            <p class="otp-code">${otp}</p>
            <div class="validity">${validity}</div>
          </div>
          
          <div class="warning">
            ⚠️ ${warning}
          </div>
        </div>
        
        <div class="footer">
          <p>${footerText}</p>
          <p>© Asuka Platform - ${new Date().getFullYear()}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Génère le contenu texte du email OTP
 */
function generateEmailText(otp: string, language: 'fr' | 'en' = 'fr', expirationMinutes: number = 10): string {
  const isFrench = language === 'fr';
  const greeting = isFrench ? 'Bonjour,' : 'Hello,';
  const instructions = isFrench
    ? 'Utilisez ce code pour vérifier votre adresse email:'
    : 'Use this code to verify your email address:';
  const validity = isFrench ? `Valide pendant ${expirationMinutes} minutes` : `Valid for ${expirationMinutes} minutes`;
  const warning = isFrench
    ? 'Ne partagez jamais ce code avec quiconque'
    : 'Never share this code with anyone';
  const footer = isFrench
    ? 'Si vous n\'avez pas demandé ce code, ignorez cet email'
    : 'If you did not request this code, please ignore this email';

  return `
${greeting}

${instructions}

${otp}

${validity}

⚠️ ${warning}

---

${footer}

© Asuka Platform
  `.trim();
}

/**
 * Génère le contenu HTML du email de validation avec lien
 */
function generateValidationEmailHTML(
  validationLink: string,
  firstName: string = 'User',
  language: 'fr' | 'en' = 'fr'
): string {
  const isFrench = language === 'fr';

  const title = isFrench ? 'Confirmez votre adresse email' : 'Confirm Your Email Address';
  const greeting = isFrench ? `Bonjour ${firstName},` : `Hello ${firstName},`;
  const instructions = isFrench
    ? 'Merci de vous être inscrit sur Asuka. Veuillez confirmer votre adresse email en cliquant sur le bouton ci-dessous.'
    : 'Thank you for signing up with Asuka. Please confirm your email address by clicking the button below.';
  const buttonText = isFrench ? 'Confirmer mon email' : 'Confirm My Email';
  const linkExpiry = isFrench
    ? 'Ce lien expire dans 24 heures.'
    : 'This link expires in 24 hours.';
  const warning = isFrench
    ? 'Si vous n\'avez pas créé ce compte, vous pouvez ignorer cet email.'
    : 'If you did not create this account, you can ignore this email.';
  const footerText = isFrench
    ? 'Cet email a été envoyé à votre adresse email de compte Asuka. Si vous avez des questions, veuillez contacter notre support.'
    : 'This email was sent to your Asuka account email address. If you have any questions, please contact our support.';

  return `
    <!DOCTYPE html>
    <html lang="${language === 'fr' ? 'fr' : 'en'}">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
          background: #f5f5f5;
          margin: 0;
          padding: 20px;
        }
        .container {
          max-width: 600px;
          margin: 0 auto;
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
          overflow: hidden;
        }
        .header {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          padding: 30px 20px;
          text-align: center;
        }
        .header h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 600;
        }
        .content {
          padding: 40px 20px;
          text-align: center;
        }
        .greeting {
          font-size: 16px;
          color: #333;
          margin-bottom: 20px;
          font-weight: 500;
        }
        .instructions {
          font-size: 14px;
          color: #666;
          margin-bottom: 30px;
          line-height: 1.6;
        }
        .button-container {
          margin: 40px 0;
        }
        .button {
          display: inline-block;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          padding: 14px 40px;
          text-decoration: none;
          border-radius: 6px;
          font-weight: 600;
          font-size: 16px;
          transition: opacity 0.3s ease;
        }
        .button:hover {
          opacity: 0.9;
        }
        .link-expiry {
          font-size: 13px;
          color: #999;
          margin-top: 20px;
          font-style: italic;
        }
        .warning {
          background: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 15px;
          margin: 30px 0;
          text-align: left;
          border-radius: 4px;
          font-size: 13px;
          color: #856404;
        }
        .footer {
          background: #f9f9f9;
          padding: 20px;
          text-align: center;
          font-size: 12px;
          color: #999;
          border-top: 1px solid #eee;
        }
        .footer-note {
          margin: 0;
          line-height: 1.6;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>${title}</h1>
        </div>
        
        <div class="content">
          <p class="greeting">${greeting}</p>
          <p class="instructions">${instructions}</p>
          
          <div class="button-container">
            <a href="${validationLink}" class="button">${buttonText}</a>
          </div>
          
          <div class="link-expiry">${linkExpiry}</div>
          
          <div class="warning">
            ⚠️ ${warning}
          </div>
        </div>
        
        <div class="footer">
          <p class="footer-note">${footerText}</p>
          <p>© Asuka Platform - ${new Date().getFullYear()}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Génère le contenu texte du email de validation avec lien
 */
function generateValidationEmailText(
  validationLink: string,
  firstName: string = 'User',
  language: 'fr' | 'en' = 'fr'
): string {
  const isFrench = language === 'fr';
  const greeting = isFrench ? `Bonjour ${firstName},` : `Hello ${firstName},`;
  const instructions = isFrench
    ? 'Merci de vous être inscrit sur Asuka. Veuillez confirmer votre adresse email en visitant le lien ci-dessous:'
    : 'Thank you for signing up with Asuka. Please confirm your email address by visiting the link below:';
  const linkExpiry = isFrench
    ? 'Ce lien expire dans 24 heures.'
    : 'This link expires in 24 hours.';
  const warning = isFrench
    ? 'Si vous n\'avez pas créé ce compte, vous pouvez ignorer cet email.'
    : 'If you did not create this account, you can ignore this email.';

  return `
${greeting}

${instructions}

${validationLink}

${linkExpiry}

${warning}

---

© Asuka Platform
  `.trim();
}

// ============================================================================
// VALIDATION
// ============================================================================

/**
 * Valide la configuration de Brevo
 */
export function validateBrevoConfiguration(): {
  isValid: boolean;
  warnings: string[];
  errors: string[];
} {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!env.BREVO_API_KEY) {
    errors.push('BREVO_API_KEY is not configured');
  }

  if (!env.BREVO_SENDER_EMAIL) {
    errors.push('BREVO_SENDER_EMAIL is not configured');
  }

  if (!env.BREVO_SENDER_NAME) {
    warnings.push('BREVO_SENDER_NAME not configured, will use default');
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.BREVO_SENDER_EMAIL || '')) {
    errors.push('BREVO_SENDER_EMAIL is not a valid email address');
  }

  return {
    isValid: errors.length === 0,
    warnings,
    errors,
  };
}

// ============================================================================
// ENVOI D'EMAIL OTP
// ============================================================================

/**
 * Envoie un email OTP via Brevo
 *
 * @param options Options d'envoi
 * @returns Résultat d'envoi
 */
export async function sendOTPEmail(options: SendEmailOTPOptions): Promise<SendEmailResult> {
  try {
    const { email, otp, language = 'fr', expirationMinutes = 10 } = options;

    // Valider l'email
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      logAuthError('EMAIL_INVALID', 'Invalid email address', undefined, { email });
      return {
        success: false,
        error: 'Invalid email address',
      };
    }

    // Préparer le payload
    const payload = {
      sender: {
        name: env.BREVO_SENDER_NAME || 'Asuka',
        email: env.BREVO_SENDER_EMAIL,
      },
      to: [
        {
          email,
        },
      ],
      subject: generateEmailSubject(language),
      htmlContent: generateEmailHTML(otp, language, expirationMinutes),
      textContent: generateEmailText(otp, language, expirationMinutes),
    };

    // Envoyer l'email via API Brevo
    const response = await axios.post(BREVO_API_URL, payload, {
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
    });

    console.log('📧 [BREVO EMAIL SENT]');
    console.log(`   To: ${email}`);
    console.log(`   Subject: ${payload.subject}`);
    console.log(`   OTP: ${otp}`);
    console.log(`   Message ID: ${response.data.messageId}`);
    console.log('');

    logAuthSuccess('EMAIL_OTP_SENT', 'OTP email sent successfully', undefined, {
      email,
      messageId: response.data.messageId,
    });

    return {
      success: true,
      messageId: response.data.messageId,
      sentAt: new Date(),
    };
  } catch (error) {
    logAuthError('EMAIL_OTP_SEND_FAILED', 'Failed to send OTP email', undefined, {
      email: options.email,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    console.error('Brevo email error:', error);

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to send email',
    };
  }
}

/**
 * Vérifie si Brevo est configuré et accessible
 */
export async function checkBrevoHealth(): Promise<boolean> {
  try {
    const config = validateBrevoConfiguration();
    if (!config.isValid) {
      console.warn('⚠️ Brevo configuration invalid:', config.errors);
      return false;
    }
    return true;
  } catch (error) {
    console.error('Brevo health check failed:', error);
    return false;
  }
}

// ============================================================================
// ENVOI D'EMAIL DE VALIDATION
// ============================================================================

/**
 * Envoie un email de validation avec lien de confirmation via Brevo
 *
 * @param options Options d'envoi
 * @returns Résultat d'envoi
 */
export async function sendValidationEmail(options: SendValidationEmailOptions): Promise<SendEmailResult> {
  try {
    const { email, validationLink, firstName = 'User', language = 'fr' } = options;

    // Valider l'email
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      logAuthError('EMAIL_INVALID', 'Invalid email address', undefined, { email });
      return {
        success: false,
        error: 'Invalid email address',
      };
    }

    // Valider le lien
    if (!validationLink || !validationLink.startsWith('http')) {
      logAuthError('VALIDATION_LINK_INVALID', 'Invalid validation link', undefined, { email });
      return {
        success: false,
        error: 'Invalid validation link',
      };
    }

    // Préparer le sujet
    const subject = language === 'en' 
      ? 'Confirm Your Email Address - Asuka'
      : 'Confirmez votre adresse email - Asuka';

    // Préparer le payload
    const payload = {
      sender: {
        name: env.BREVO_SENDER_NAME || 'Asuka',
        email: env.BREVO_SENDER_EMAIL,
      },
      to: [
        {
          email,
        },
      ],
      subject,
      htmlContent: generateValidationEmailHTML(validationLink, firstName, language),
      textContent: generateValidationEmailText(validationLink, firstName, language),
    };

    // Envoyer l'email via API Brevo
    const response = await axios.post(BREVO_API_URL, payload, {
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
    });

    console.log('📧 [BREVO VALIDATION EMAIL SENT]');
    console.log(`   To: ${email}`);
    console.log(`   Subject: ${subject}`);
    console.log(`   Name: ${firstName}`);
    console.log(`   Language: ${language}`);
    console.log(`   Message ID: ${response.data.messageId}`);
    console.log('');

    logAuthSuccess('EMAIL_VALIDATION_SENT', 'Validation email sent successfully', undefined, {
      email,
      messageId: response.data.messageId,
    });

    return {
      success: true,
      messageId: response.data.messageId,
      sentAt: new Date(),
    };
  } catch (error) {
    logAuthError('EMAIL_VALIDATION_SEND_FAILED', 'Failed to send validation email', undefined, {
      email: options.email,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    console.error('Brevo validation email error:', error);

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to send email',
    };
  }
}

// ============================================================================
// GÉNÉRATEURS DE CONTENU POUR EMAIL DE RÉINITIALISATION
// ============================================================================

/**
 * Génère le contenu HTML du email de réinitialisation de mot de passe
 */
function generatePasswordResetEmailHTML(
  resetLink: string,
  firstName: string = 'User',
  language: 'fr' | 'en' = 'fr'
): string {
  const isFrench = language === 'fr';

  const title = isFrench ? 'Réinitialiser votre mot de passe' : 'Reset Your Password';
  const greeting = isFrench ? 'Bonjour,' : 'Hello,';
  const instructions = isFrench
    ? 'Nous avons reçu une demande de réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour créer un nouveau mot de passe:'
    : 'We received a request to reset your password. Click the button below to create a new password:';
  const buttonText = isFrench ? 'Réinitialiser le mot de passe' : 'Reset Password';
  const linkExpiry = isFrench
    ? 'Ce lien expire dans 1 heure.'
    : 'This link expires in 1 hour.';
  const warning = isFrench
    ? 'Si vous n\'avez pas demandé cette réinitialisation, vous pouvez ignorer cet email.'
    : 'If you did not request this password reset, you can ignore this email.';
  const footerText = isFrench
    ? 'Asuka - Plateforme de développement des compétences'
    : 'Asuka - Skills Development Platform';

  return `
    <!DOCTYPE html>
    <html lang="${language === 'fr' ? 'fr' : 'en'}">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        body {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
          background: #f5f5f5;
          margin: 0;
          padding: 20px;
        }
        .container {
          max-width: 600px;
          margin: 0 auto;
          background: white;
          border-radius: 8px;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
          overflow: hidden;
        }
        .header {
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          padding: 30px 20px;
          text-align: center;
        }
        .header h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 600;
        }
        .content {
          padding: 40px 20px;
        }
        .greeting {
          font-size: 16px;
          color: #333;
          margin-bottom: 20px;
          font-weight: 500;
        }
        .instructions {
          font-size: 14px;
          color: #666;
          margin-bottom: 30px;
          line-height: 1.6;
        }
        .button-container {
          margin: 40px 0;
          text-align: center;
        }
        .button {
          display: inline-block;
          background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          color: white;
          padding: 14px 40px;
          text-decoration: none;
          border-radius: 6px;
          font-weight: 600;
          font-size: 16px;
          transition: opacity 0.3s ease;
        }
        .button:hover {
          opacity: 0.9;
        }
        .link-expiry {
          font-size: 13px;
          color: #999;
          margin-top: 20px;
          text-align: center;
          font-style: italic;
        }
        .warning {
          background: #fff3cd;
          border-left: 4px solid #ffc107;
          padding: 15px;
          margin: 30px 0;
          border-radius: 4px;
          font-size: 13px;
          color: #856404;
        }
        .footer {
          background: #f9f9f9;
          padding: 20px;
          text-align: center;
          font-size: 12px;
          color: #999;
          border-top: 1px solid #eee;
        }
        .footer-note {
          margin: 0;
          line-height: 1.6;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>${title}</h1>
        </div>
        
        <div class="content">
          <p class="greeting">${greeting}</p>
          <p class="instructions">${instructions}</p>
          
          <div class="button-container">
            <a href="${resetLink}" class="button">${buttonText}</a>
          </div>
          
          <div class="link-expiry">${linkExpiry}</div>
          
          <div class="warning">
            ⚠️ ${warning}
          </div>
        </div>
        
        <div class="footer">
          <p class="footer-note">${footerText}</p>
          <p>© Asuka Platform - ${new Date().getFullYear()}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Génère le contenu texte du email de réinitialisation de mot de passe
 */
function generatePasswordResetEmailText(
  resetLink: string,
  firstName: string = 'User',
  language: 'fr' | 'en' = 'fr'
): string {
  const isFrench = language === 'fr';
  const greeting = isFrench ? `Bonjour ${firstName},` : `Hello ${firstName},`;
  const instructions = isFrench
    ? 'Nous avons reçu une demande de réinitialisation de votre mot de passe. Veuillez utiliser le lien ci-dessous pour créer un nouveau mot de passe:'
    : 'We received a request to reset your password. Please use the link below to create a new password:';
  const linkExpiry = isFrench
    ? 'Ce lien expire dans 1 heure.'
    : 'This link expires in 1 hour.';
  const warning = isFrench
    ? 'Si vous n\'avez pas demandé cette réinitialisation, vous pouvez ignorer cet email.'
    : 'If you did not request this password reset, you can ignore this email.';

  return `
${greeting}

${instructions}

${resetLink}

${linkExpiry}

${warning}

---

© Asuka Platform
  `.trim();
}

// ============================================================================
// ENVOI D'EMAIL DE RÉINITIALISATION DE MOT DE PASSE
// ============================================================================

/**
 * Envoie un email de réinitialisation de mot de passe via Brevo
 *
 * @param options Options d'envoi
 * @returns Résultat d'envoi
 */
export async function sendPasswordResetEmail(options: SendPasswordResetEmailOptions): Promise<SendEmailResult> {
  try {
    const { email, resetLink, firstName = 'User', language = 'fr' } = options;

    // Valider l'email
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      logAuthError('EMAIL_INVALID', 'Invalid email address', undefined, { email });
      return {
        success: false,
        error: 'Invalid email address',
      };
    }

    // Valider le lien
    if (!resetLink || !resetLink.startsWith('http')) {
      logAuthError('RESET_LINK_INVALID', 'Invalid reset link', undefined, { email });
      return {
        success: false,
        error: 'Invalid reset link',
      };
    }

    // Préparer le sujet
    const subject = language === 'en' 
      ? 'Reset Your Password - Asuka'
      : 'Réinitialiser votre mot de passe - Asuka';

    // Préparer le payload
    const payload = {
      sender: {
        name: env.BREVO_SENDER_NAME || 'Asuka',
        email: env.BREVO_SENDER_EMAIL,
      },
      to: [
        {
          email,
        },
      ],
      subject,
      htmlContent: generatePasswordResetEmailHTML(resetLink, firstName, language),
      textContent: generatePasswordResetEmailText(resetLink, firstName, language),
    };

    // Envoyer l'email via API Brevo
    const response = await axios.post(BREVO_API_URL, payload, {
      headers: {
        'api-key': env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
    });

    console.log('📧 [BREVO PASSWORD RESET EMAIL SENT]');
    console.log(`   To: ${email}`);
    console.log(`   Subject: ${subject}`);
    console.log(`   Name: ${firstName}`);
    console.log(`   Language: ${language}`);
    console.log(`   Message ID: ${response.data.messageId}`);
    console.log('');

    logAuthSuccess('PASSWORD_RESET_EMAIL_SENT', 'Password reset email sent successfully', undefined, {
      email,
      messageId: response.data.messageId,
    });

    return {
      success: true,
      messageId: response.data.messageId,
      sentAt: new Date(),
    };
  } catch (error) {
    logAuthError('PASSWORD_RESET_EMAIL_SEND_FAILED', 'Failed to send password reset email', undefined, {
      email: options.email,
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    console.error('Brevo password reset email error:', error);

    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to send email',
    };
  }
}
