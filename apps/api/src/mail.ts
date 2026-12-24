// The e-mails, and who sends them: Microsoft Graph when it is configured (graph.ts, chosen in
// index.ts); otherwise on a developer PC they are written in the API's console, and on the VM
// nothing is sent. An e-mail only ever contains a link, never content or documents (the
// publication e-mail apart: its title and summary, newsletter.ts).

export type Mail = { to: string; subject: string; text: string };
export type Mailer = (mail: Mail) => Promise<void>;

export const consoleMailer: Mailer = async (mail) => {
  console.log(`\n--- E-mail (development only, not sent) to ${mail.to}\n${mail.subject}\n\n${mail.text}\n---\n`);
};

// Every e-mail ends with the name of the management company running this environment
// (COMPANY_NAME, wrapped around the mailer in index.ts): the templates below carry no name.
// No name set: the e-mails go unsigned.
export function withSignature(mailer: Mailer, companyName: string): Mailer {
  const name = companyName.trim();
  if (!name) return mailer;
  return (mail) => mailer({ ...mail, text: `${mail.text}\n\n${name}` });
}

export function activationMail(to: string, link: string): Mail {
  return {
    to,
    subject: "Overlook : activez votre compte",
    text: [
      "Bonjour,",
      "",
      "Un compte Overlook a été créé pour vous. Pour l'activer, ouvrez ce lien (valable 72 heures, une seule fois) :",
      link,
      "",
      "Vous choisirez votre mot de passe, puis vous relierez une application d'authentification",
      "(Microsoft Authenticator, Google Authenticator…) en scannant un QR code.",
    ].join("\n"),
  };
}

export function resetMail(to: string, link: string): Mail {
  return {
    to,
    subject: "Overlook : nouveau mot de passe",
    text: [
      "Bonjour,",
      "",
      "Pour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure, une seule fois) :",
      link,
      "",
      "Le code de votre application d'authentification vous sera demandé.",
      "Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe ne change pas.",
    ].join("\n"),
  };
}

// Something happened on a request the person follows: a link, nothing else (no subject, no
// fund name, no message: the e-mail may be read by anyone with access to the mailbox)
export function notificationMail(to: string, link: string): Mail {
  return {
    to,
    subject: "Overlook : du nouveau sur une de vos demandes",
    text: [
      "Bonjour,",
      "",
      "Il y a du nouveau sur une demande que vous suivez. Pour la voir, connectez-vous :",
      link,
      "",
      "Vous recevez cet e-mail parce que vous suivez le fonds concerné.",
    ].join("\n"),
  };
}

// Sends the activation e-mail when sending is configured. The link is also given back to whoever
// created the account, to pass on by hand if needed: false tells them the e-mail did not go.
export async function sendActivation(mailer: Mailer | null, to: string, link: string): Promise<boolean> {
  if (!mailer) return false;
  try {
    await mailer(activationMail(to, link));
    return true;
  } catch (err) {
    console.error(`Activation e-mail to ${to} not sent:`, err instanceof Error ? err.message : err);
    return false;
  }
}
