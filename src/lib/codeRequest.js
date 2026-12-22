// "Request code": a LinkedIn message to the site owner asking for an access code.

/**
 * Where the button goes. For a profile link (linkedin.com/in/name) that is LinkedIn's message window with the
 * owner as the recipient. LinkedIn does not document this address, so the page also links to the profile itself.
 * Any other LinkedIn address is opened as it is.
 * @param {string} linkedin the owner's LinkedIn link, already checked by the server
 */
export function messageUrl(linkedin) {
  const profile = new URL(linkedin).pathname.match(/^\/in\/([^/]+)/);
  return profile ? `https://www.linkedin.com/messaging/compose/?recipient=${profile[1]}` : linkedin;
}

/** The message to paste. Under 200 characters, so it also fits a LinkedIn connection note. @param {string} [ownerName] */
export const requestMessage = (ownerName) =>
  `Hi${ownerName ? ` ${ownerName}` : ''}, could I please get an access code for Interview Room, your AI mock interview tool? Thank you!`;
