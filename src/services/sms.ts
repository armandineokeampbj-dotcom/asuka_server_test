/**
 * Service SMS/OTP - Interface pour envoi SMS
 *
 * STUB: Actuellement log uniquement (prêt pour intégration réelle)
 * Providers supportés:
 * - Twilio
 * - AWS SNS
 * - Vonage
 * - OVH
 */

export interface SMSProvider {
  name: string;
  isConfigured: boolean;
}

export interface SendOTPResult {
  success: boolean;
  message?: string;
  error?: string;
  providerId?: string;
  sentAt?: Date;
}

export interface SMSOptions {
  phoneNumber: string;
  otp: string;
  language?: 'fr' | 'en';
  expirationMinutes?: number;
}

/**
 * Détecte le provider SMS configuré
 */
function getConfiguredProvider(): SMSProvider {
  const providerType = process.env.SMS_PROVIDER || 'STUB';

  switch (providerType.toUpperCase()) {
    case 'TWILIO':
      return {
        name: 'Twilio',
        isConfigured: !!(
          process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_PHONE_NUMBER
        ),
      };
    case 'VONAGE':
      return {
        name: 'Vonage',
        isConfigured: !!(
          process.env.VONAGE_API_KEY &&
          process.env.VONAGE_API_SECRET
        ),
      };
    case 'AWS_SNS':
      return {
        name: 'AWS SNS',
        isConfigured: !!(
          process.env.AWS_REGION &&
          process.env.AWS_ACCESS_KEY_ID &&
          process.env.AWS_SECRET_ACCESS_KEY
        ),
      };
    default:
      return { name: 'STUB (Development)', isConfigured: true };
  }
}

/**
 * Génère le message SMS selon la langue
 */
function generateSMSMessage(options: SMSOptions): string {
  const { otp, language = 'fr', expirationMinutes = 10 } = options;

  if (language === 'en') {
    return `Your Asuka verification code is: ${otp}\nValid for ${expirationMinutes} minutes.\nDo not share this code.`;
  }

  return `Votre code de vérification Asuka est: ${otp}\nValide ${expirationMinutes} minutes.\nNe partagez jamais ce code.`;
}

/**
 * STUB: Envoie l'OTP (actuellement log seulement)
 *
 * En production, utiliser un vrai provider SMS
 * Exemple d'intégration Twilio:
 * ```typescript
 * const twilio = require('twilio');
 * const client = twilio(accountSid, authToken);
 * await client.messages.create({
 *   body: message,
 *   from: process.env.TWILIO_PHONE_NUMBER,
 *   to: phoneNumber,
 * });
 * ```
 */
async function sendSMSStub(options: SMSOptions): Promise<SendOTPResult> {
  const message = generateSMSMessage(options);

  console.log('📱 [SMS STUB - DEVELOPMENT MODE]');
  console.log(`   To: ${options.phoneNumber}`);
  console.log(`   OTP: ${options.otp}`);
  console.log(`   Message: ${message.replace(/\n/g, ' | ')}`);
  console.log('');

  // Simuler un délai d'envoi
  await new Promise(resolve => setTimeout(resolve, 100));

  return {
    success: true,
    message: 'SMS sent successfully (STUB mode)',
    providerId: 'stub',
    sentAt: new Date(),
  };
}

/**
 * Envoie un code OTP via SMS
 *
 * @param options Options d'envoi SMS
 * @returns Résultat d'envoi
 */
export async function sendOTPSMS(options: SMSOptions): Promise<SendOTPResult> {
  const provider = getConfiguredProvider();

  if (!provider.isConfigured) {
    console.warn(`⚠️  SMS Provider ${provider.name} not configured. Using STUB mode.`);
    return sendSMSStub(options);
  }

  // TODO: Implémenter les providers réels ici
  // Pour l'instant, utiliser STUB
  if (provider.name === 'STUB (Development)') {
    return sendSMSStub(options);
  }

  // Placeholder pour providers futurs
  return sendSMSStub(options);
}

/**
 * Vérifie si les SMS sont configurés en production
 */
export function validateSMSConfiguration(): {
  isValid: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];

  if (process.env.NODE_ENV === 'production') {
    const provider = getConfiguredProvider();

    if (!provider.isConfigured) {
      warnings.push(
        `SMS Provider ${provider.name} not properly configured in production. Users may not receive OTP codes.`
      );
    }
  }

  return {
    isValid: warnings.length === 0,
    warnings,
  };
}

/**
 * Logs les infos du provider SMS (pour debug)
 */
export function logSMSProviderInfo(): void {
  const provider = getConfiguredProvider();
  console.log(`📱 SMS Provider: ${provider.name} (${provider.isConfigured ? 'Configured' : 'Not configured'})`);
}
