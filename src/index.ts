import 'dotenv/config';

if (process.env.CLAWD_PAUSED?.trim().toLowerCase() === 'true') {
  console.log('Clawd en pause.');
} else {
  await import('./bot.js');
}
