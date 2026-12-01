/**
 * The words of the sign-in page, the first screen a person sees. They are for staff and counterparts who are not
 * data specialists: plain, short, no blame, and each error says what happened and what to do next. Sign-in is the
 * only page that reads them, so they sit apart from `LAYOUT` and the workspace does not ship them.
 *
 * Sign-in is two steps: the email, then the code the email brings. A code rather than a link, because mail filters
 * at large organisations open every link in an email to check it, and a sign-in link works once.
 */
export const SIGN_IN = Object.freeze({
  title: "Sign in to see the school screening",
  lead: "Use your work email. We will email you a code that signs you in once.",
  emailLabel: "Work email",
  button: "Email me a code",
  /** On the button while the email is being sent, so a second click does not ask again. */
  sending: "Sending the code",
  /** The second step, once the code is sent. */
  sent: (email: string) => `We emailed a code to ${email}. Enter it here within 15 minutes.`,
  /** The second step, when a code went to this address in the last minute and no new one was sent. */
  alreadySent: (email: string) =>
    `We emailed a code to ${email} in the last minute. Enter that code, or ask for a new one in a minute.`,
  codeLabel: "Code from the email",
  codeButton: "Sign in",
  /** On the button while the code is being checked. */
  checking: "Checking the code",
  /** Back to the first step, with the email filled in. */
  restart: "Get a new code or use another email",
  /** Names the links under the card to the pages anyone can read: the method, about and privacy. */
  moreLabel: "About this site",
  /** Under the form, when the site cannot send codes yet. */
  unavailable: "Signing in is not available until the site is set up.",
  /** By the `error` the page is opened with. */
  errors: Object.freeze({
    allowlist:
      "This email does not have access yet. Try your work email, or ask the project team to add you.",
    callback: "That sign-in link has expired or was already used. Ask for a code below.",
    code: "That code is wrong or has expired. Check the email and try again, or ask for a new code.",
    configuration:
      "Signing in is not set up for this site yet. Ask the project team to finish setting it up.",
    delivery:
      "We could not send the email. Try again in a moment, and tell the project team if it keeps happening.",
    restart: "That sign-in has ended. Ask for a new code below.",
    busy: "We could not check the code just now. Try again in a minute, and tell the project team if it keeps happening.",
  }),
});
