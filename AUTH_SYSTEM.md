# 🔐 Système d'Authentification - Documentation Complète

## 📋 Vue d'Ensemble

Le système d'authentification ASUKA est **production-ready** avec:
- ✅ Inscription sécurisée avec validation OTP (SMS)
- ✅ Vérification obligatoire du numéro de téléphone
- ✅ Authentification JWT 7 jours
- ✅ Gestion complète du profil utilisateur
- ✅ Rate limiting robuste
- ✅ Logs sécurité centralisés
- ✅ Support multi-langue (FR/EN)

---

## 🚀 FLUX D'AUTHENTIFICATION COMPLET

### 1. INSCRIPTION (3 ÉTAPES)

#### Étape 1: POST /api/auth/register

**Request:**
```bash
curl -X POST http://localhost:3001/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "phone": "+33612345678",
    "firstName": "Jean",
    "lastName": "Dupont",
    "email": "jean@example.com",
    "password": "SecurePass123!",
    "location": "Paris",
    "country": "FR",
    "language": "fr"
  }'
```

**Validation:**
- Phone: format mobile valide
- FirstName/LastName: 2-50 caractères
- Password: 8-100 caractères
- Country: code 2 caractères (ex: FR, US)
- Language: fr ou en

**Response (201):**
```json
{
  "message": "Registration successful. Check your SMS for the verification code.",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "phone": "+33612345678",
  "otpExpiresIn": "10 minutes"
}
```

**Après cette requête:**
- ✅ Utilisateur créé avec `isVerified=false`
- ✅ OTP généré (6 chiffres)
- ✅ OTP envoyé via SMS (ou log en mode développement)
- ✅ OTP expire dans 10 minutes

---

#### Étape 2: POST /api/auth/verify-phone

**Request:**
```bash
curl -X POST http://localhost:3001/api/auth/verify-phone \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000",
    "otp": "123456"
  }'
```

**Response (200):**
```json
{
  "message": "Phone verified successfully",
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "phone": "+33612345678",
    "firstName": "Jean",
    "lastName": "Dupont",
    "email": "jean@example.com",
    "language": "fr",
    "isVerified": true
  }
}
```

**Protection OTP:**
- ❌ Code expirant après 10 minutes
- ❌ Max 3 tentatives par fenêtre de 10 minutes
- ❌ Message d'erreur: "Too many OTP attempts. Please request a new code."

---

#### Étape 3: STOCKAGE TOKEN CLIENT

```javascript
// Frontend React/TypeScript
localStorage.setItem('authToken', response.token);

// Pour les requêtes futures:
const headers = {
  'Authorization': `Bearer ${localStorage.getItem('authToken')}`
};
```

---

### 2. ACCÈS ESPACE CLIENT (APRÈS VÉRIFICATION)

#### GET /api/me - Profil Utilisateur (PROTÉGÉ)

**Request:**
```bash
curl -X GET http://localhost:3001/api/me \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**Response (200):**
```json
{
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "phone": "+33612345678",
    "email": "jean@example.com",
    "firstName": "Jean",
    "lastName": "Dupont",
    "location": "Paris",
    "country": "FR",
    "language": "fr",
    "isVerified": true,
    "phoneVerifiedAt": "2024-01-15T10:30:00Z",
    "balance": 0,
    "pendingBalance": 0,
    "status": "active",
    "role": "user",
    "interests": [],
    "lastLoginAt": "2024-01-15T10:30:00Z",
    "createdAt": "2024-01-15T10:25:00Z",
    "updatedAt": "2024-01-15T10:30:00Z"
  }
}
```

---

#### PATCH /api/me - Modifier Profil (PROTÉGÉ)

**Request:**
```bash
curl -X PATCH http://localhost:3001/api/me \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "firstName": "Jean-Claude",
    "location": "Lyon",
    "interests": ["finance", "startup"]
  }'
```

---

#### PATCH /api/me/password - Changer Mot de Passe (PROTÉGÉ)

**Request:**
```bash
curl -X PATCH http://localhost:3001/api/me/password \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "currentPassword": "SecurePass123!",
    "newPassword": "NewSecurePass456!",
    "confirmPassword": "NewSecurePass456!"
  }'
```

---

#### GET /api/me/transactions - Historique (PROTÉGÉ)

**Request:**
```bash
curl -X GET http://localhost:3001/api/me/transactions \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**Response (200):**
```json
{
  "transactions": [
    {
      "_id": "...",
      "userId": "550e8400-e29b-41d4-a716-446655440000",
      "type": "reward",
      "label": "Survey completed",
      "amount": 5.50,
      "createdAt": "2024-01-15T11:00:00Z"
    }
  ],
  "count": 1
}
```

---

### 3. LOGIN (APRÈS INSCRIPTION)

#### POST /api/auth/login

**Request:**
```bash
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "phone": "+33612345678",
    "password": "SecurePass123!"
  }'
```

**Validation Requise:**
- ✅ Utilisateur doit exister
- ✅ Password doit correspondre
- ✅ Compte DOIT être vérifié (`isVerified=true`)
- ✅ Compte DOIT être actif (`status=active`)

**Response (200):**
```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "phone": "+33612345678",
    "firstName": "Jean",
    "lastName": "Dupont",
    "email": "jean@example.com",
    "language": "fr",
    "isVerified": true,
    "balance": 0
  }
}
```

**Erreurs Possibles:**
- 401: `{ error: "Invalid credentials" }` - phone ou password incorrect
- 403: `{ error: "Account not verified...", userId: "..." }` - doit vérifier téléphone
- 403: `{ error: "Account is suspended" }` - compte suspendu

---

### 4. RESEND OTP (CAS EXCEPTIONNELS)

#### POST /api/auth/resend-otp

**Utilisation:** Si utilisateur n'a pas reçu l'OTP initial

**Request:**
```bash
curl -X POST http://localhost:3001/api/auth/resend-otp \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "550e8400-e29b-41d4-a716-446655440000"
  }'
```

**Response (200):**
```json
{
  "message": "New verification code sent to your phone",
  "otpExpiresIn": "10 minutes"
}
```

**Erreurs:**
- 400: User already verified
- 404: User not found

---

## 🔒 SÉCURITÉ IMPLÉMENTÉE

### JWT Token
- ✅ Signature HMAC-SHA256
- ✅ Expiration: 7 jours
- ✅ Payload: `{ id: userId }`
- ✅ Validation stricte

### Rate Limiting
- Global: **100 requêtes / 15 minutes** par IP
- Auth routes: **5 requêtes / 15 minutes** par IP
- OTP verification: **3 tentatives / 10 minutes** par utilisateur

### Password
- ✅ Hashage Bcrypt (10 rounds)
- ✅ Jamais stocké en clair
- ✅ Jamais retourné dans les réponses

### OTP
- ✅ 6 chiffres aléatoires
- ✅ Expiration 10 minutes
- ✅ Unique par utilisateur
- ✅ Nettoyé après succès

### Champs Sécurité
- ✅ `isVerified`: Boolean - compte vérifié
- ✅ `status`: active/suspended/inactive
- ✅ `failedLoginAttempts`: Tracking bruteforce
- ✅ `lastLoginAt`: Dernière connexion
- ✅ `phoneVerifiedAt`: Quand vérifié

---

## 📝 STRUCTURE USER SCHEMA

```typescript
{
  _id: string (UUID),
  
  // Identité
  phone: string (unique, indexed),
  email: string (optional, unique),
  firstName: string,
  lastName: string,
  
  // Localisation
  location: string,
  country: string,
  language: 'fr' | 'en',
  
  // Sécurité
  passwordHash: string,
  role: 'user' | 'admin',
  
  // Vérification
  isVerified: boolean (default: false),
  phoneVerifiedAt: Date,
  otpCode: string,
  otpExpiresAt: Date,
  otpAttempts: number,
  otpLastAttemptAt: Date,
  
  // Finance (prêt pour wallet)
  balance: number (default: 0),
  pendingBalance: number (default: 0),
  status: 'active' | 'suspended' | 'inactive',
  
  // Tracking
  lastLoginAt: Date,
  lastActivityAt: Date,
  failedLoginAttempts: number,
  lastFailedLoginAt: Date,
  
  // Métadonnées
  interests: string[],
  createdAt: Date,
  updatedAt: Date,
}
```

---

## 🎯 MIDDLEWARE DISPONIBLES

### authenticate
```typescript
import { authenticate, AuthRequest } from '../middleware/auth';

// Protéger une route
router.get('/endpoint', authenticate, handler);

// handler reçoit req.user rempli
```

### requireVerified
```typescript
import { requireVerified } from '../middleware/verified';

// Route accessible SEULEMENT si phone vérifié
router.get('/dashboard', authenticate, requireVerified, handler);
```

### requireVerifiedAndActive
```typescript
import { requireVerifiedAndActive } from '../middleware/verified';

// Route accessible SEULEMENT si vérifié ET compte actif
router.get('/wallet', authenticate, requireVerifiedAndActive, handler);
```

---

## 📊 LOGS D'AUTHENTIFICATION

Tous les événements auth sont loggés:

```
REGISTER_START, REGISTER_SUCCESS, REGISTER_FAILED
OTP_GENERATED, OTP_SENT, OTP_SEND_FAILED
OTP_VERIFY_START, OTP_VERIFY_SUCCESS, OTP_VERIFY_FAILED
OTP_EXPIRED, OTP_ATTEMPTS_EXCEEDED
LOGIN_START, LOGIN_SUCCESS, LOGIN_FAILED
LOGIN_UNVERIFIED, ACCOUNT_SUSPENDED
RESEND_OTP, USER_NOT_FOUND
TOKEN_INVALID, TOKEN_EXPIRED
```

**Format (développement):**
```
[2024-01-15T10:30:00Z] ✅ REGISTER_SUCCESS: User registered, OTP sent
```

**Format (production - JSON structuré):**
```json
{
  "timestamp": "2024-01-15T10:30:00Z",
  "eventType": "REGISTER_SUCCESS",
  "userId": "550e8400-e29b-41d4-a716-446655440000",
  "phone": "+33612345678",
  "status": "success",
  "message": "User registered, OTP sent",
  "details": { "email": "jean@example.com" }
}
```

---

## 🔧 CONFIGURATION REQUISE (.env)

```env
# Base de données
MONGODB_URI=mongodb+srv://user:pass@cluster.mongodb.net/asuka?retryWrites=true

# Sécurité JWT
JWT_SECRET=your_very_long_secret_key_min_32_chars_here

# Serveur
NODE_ENV=production
PORT=3001

# Frontend
FRONTEND_URL=https://app.asuka.com

# SMS Provider (optionnel pour développement)
SMS_PROVIDER=STUB  # ou: TWILIO, VONAGE, AWS_SNS

# Si Twilio:
# TWILIO_ACCOUNT_SID=...
# TWILIO_AUTH_TOKEN=...
# TWILIO_PHONE_NUMBER=+1234567890
```

---

## ✅ CHECKLIST AVANT PRODUCTION

- [ ] JWT_SECRET configuré (min 32 caractères)
- [ ] MONGODB_URI pointant vers BD production
- [ ] SMS Provider réel configuré (pas STUB)
- [ ] FRONTEND_URL défini pour CORS
- [ ] NODE_ENV=production
- [ ] Rate limiting activé
- [ ] Logs sauvegardés (ELK/CloudWatch)
- [ ] Email notifications configuré (optionnel)
- [ ] Monitoring + alertes actif
- [ ] Backup MongoDB quotidien

---

## 🚨 MIGRATION DEPUIS L'ANCIEN SYSTÈME

Si vous aviez des utilisateurs avec l'ancien système:

```typescript
// Migration Script (à exécuter une seule fois)
async function migrateOldUsers() {
  const collections = await getCollections();
  
  // Ajouter les champs manquants
  await collections.users.updateMany(
    { isVerified: { $exists: false } },
    {
      $set: {
        isVerified: true, // Marquer anciens users comme vérifiés
        phoneVerifiedAt: new Date(),
        balance: 0,
        pendingBalance: 0,
        status: 'active',
        otpAttempts: 0,
        failedLoginAttempts: 0,
      }
    }
  );
}
```

---

## 📞 SUPPORT

Pour toute question ou bug:
1. Vérifier les logs (console en dev, CloudWatch en prod)
2. Consulter la section "Erreurs Possibles"
3. Contacter l'équipe backend

---

**Dernière mise à jour:** 15 Janvier 2024  
**Version:** 2.0.0 (Production-Ready)
