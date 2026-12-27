import { defineErrorCodes } from "better-auth";

export const PLEX_ERROR_CODES = defineErrorCodes({
  PLEX_UNAVAILABLE: "Plex is not available right now. Please try again.",
  PLEX_CALLBACK_URL_NOT_ALLOWED: "Sign-in cannot return to an authentication endpoint.",
  PLEX_TOKEN_IS_SERVER_ONLY: "Plex tokens are only available on the server.",
});
