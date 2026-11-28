
const CLIENT_EMAIL_COLUMNS = Object.freeze([
  'email',
  'mail1', 'mail2', 'mail3', 'mail4', 'mail5',
  'mail6', 'mail7', 'mail8', 'mail9', 'mail10',
]);
const CLIENT_BON_EMAIL_COLUMNS = Object.freeze(['email_bon']);
const MEASURE_CLIENT_EMAIL_COLUMNS = Object.freeze([
  'email',
  'email_bon',
  'mail1', 'mail2', 'mail3', 'mail4', 'mail5',
  'mail6', 'mail7', 'mail8', 'mail9', 'mail10',
  'mail_bon1', 'mail_bon2', 'mail_bon3', 'mail_bon4', 'mail_bon5',
  'mail_bon6', 'mail_bon7', 'mail_bon8', 'mail_bon9', 'mail_bon10',
]);
const AFFRETEUR_EMAIL_COLUMNS = Object.freeze([
  'email',
  'mail1', 'mail2', 'mail3', 'mail4', 'mail5',
]);
const CLIENT_WEIGHT_DECIMAL_COLUMN = 'poids_decimales';
const MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN = 'poids_charge_saisi_manuellement';
const MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN = 'poids_vide_saisi_manuellement';
const MEASURE_TARIF_JOUR_COLUMN = 'tarif_jour';
const ENFONCEMENT_POSITION_VALUES = Object.freeze(['avant', 'milieu', 'milieu_1', 'milieu_2', 'arriere']);
const MEASURE_WEIGHT_DECIMAL_COLUMNS = Object.freeze([
  { table: 'mesures', column: 'poids_charge' },
  { table: 'mesures', column: 'poids_vide' },
  { table: 'mesures', column: 'poids_annonce' },
  { table: 'mesures', column: 'tonnage_resultant' },
  { table: 'mesure_marchandises', column: 'poids' },
]);
const BOAT_FICHE_WEIGHT_DECIMAL_COLUMNS = Object.freeze([
  { table: 'bateau_fiches', column: 'tonnage_annonce' },
  { table: 'bateau_fiches', column: 'tonnage_net' },
]);
const PROFILE_USER_TABLES = Object.freeze(['utilisateurs_internes', 'utilisateurs', 'users']);
const PROFILE_PHOTO_COLUMN = 'photo_profil';
const PROFILE_SIGNATURE_COLUMN = 'signature_base64';
const PASSWORD_COLUMN_CANDIDATES = Object.freeze(['password', 'mot_de_passe', 'password_hash']);
const MEASURE_VALIDATED_COLUMN_CANDIDATES = Object.freeze(['validee', 'validated', 'is_validated']);
const MEASURE_EMAIL_SENT_COLUMN_CANDIDATES = Object.freeze(['email_envoye', 'email_sent', 'mail_envoye', 'envoye', 'sent']);

module.exports = {
  CLIENT_EMAIL_COLUMNS,
  CLIENT_BON_EMAIL_COLUMNS,
  MEASURE_CLIENT_EMAIL_COLUMNS,
  AFFRETEUR_EMAIL_COLUMNS,
  CLIENT_WEIGHT_DECIMAL_COLUMN,
  MEASURE_MANUAL_CHARGE_WEIGHT_COLUMN,
  MEASURE_MANUAL_EMPTY_WEIGHT_COLUMN,
  MEASURE_TARIF_JOUR_COLUMN,
  ENFONCEMENT_POSITION_VALUES,
  MEASURE_WEIGHT_DECIMAL_COLUMNS,
  BOAT_FICHE_WEIGHT_DECIMAL_COLUMNS,
  PROFILE_USER_TABLES,
  PROFILE_PHOTO_COLUMN,
  PROFILE_SIGNATURE_COLUMN,
  PASSWORD_COLUMN_CANDIDATES,
  MEASURE_VALIDATED_COLUMN_CANDIDATES,
  MEASURE_EMAIL_SENT_COLUMN_CANDIDATES,
};
