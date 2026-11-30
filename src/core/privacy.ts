// Les motifs visent les valeurs divulguées, pour laisser passer les questions générales.
const contact = [
  /[\p{L}\p{M}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/iu,
  /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/u,
  /(?:^|[^\d])(?:\+33[ .-]?[1-9]|0[1-9])(?:[ .-]?\d{2}){4}(?!\d)/u,
  /\b(?:mon (?:adresse|nom de famille|numéro de téléphone|mot de passe)|ma clé (?:api|privée))\s*(?:est\b|[:=]|c['’]est\b)\s*\S/iu,
  /\bj['’]habite (?:au |à la |au numéro )\d+/iu,
];
const credentials = [
  /https?:\/\/(?:[\w.-]+\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/\S+/iu,
  /\b(?:sk-(?:or-v\d+-)?[\w-]{16,}|gh[pousr]_[\w]{20,}|[\w-]{22,28}\.[\w-]{6}\.[\w-]{20,})\b/iu,
  /(?:postgres(?:ql)?|rediss?):\/\/[^\s]+:[^\s]+@/iu,
  /\b(?:api[_ -]?key|password|discord[_ -]?token)\s*[:=]\s*\S/iu,
  /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/u,
];
export function privateContent(text: string) {
  return contact.some(pattern => pattern.test(text)) || credentials.some(pattern => pattern.test(text));
}
