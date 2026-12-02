// Reads environment variables. Secrets NEVER appear in browser code:
// only this file and the other files in src/ touch them, and none of
// those files is ever served to the browser. Only src/server.js sends
// static files from public/, and src/ is not inside public/.

function required(name) {
  const value = process.env[name];
  if (!value) {
    // Fail fast with a clear message. Never print the value of any secret.
    throw new Error(`Missing environment variable: ${name}. Set it in your .env file or in Railway settings.`);
  }
  return value;
}

const env = {
  get supabaseUrl() { return required('SUPABASE_URL'); },
  get supabaseServiceKey() { return required('SUPABASE_SERVICE_KEY'); },
  get supabaseAnonKey() { return process.env.SUPABASE_ANON_KEY || ''; },
  get hitpayApiKey() { return required('HITPAY_API_KEY'); },
  get hitpayWebhookSalt() { return required('HITPAY_WEBHOOK_SALT'); },
  get hitpayBaseUrl() { return required('HITPAY_BASE_URL'); },
  get baseUrl() { return required('BASE_URL'); },
  get port() { return process.env.PORT || 3000; }
};

module.exports = env;
