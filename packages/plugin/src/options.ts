import type { PlexProfile } from "./plex-api";

/** User fields returned by `mapProfileToUser`. Extra keys are written to your additional user fields. */
export type PlexMappedUser = {
  /** The Plex account id always identifies the account, so it cannot be mapped. */
  id?: never;
  name?: string;
  email?: string | null;
  emailVerified?: boolean;
  image?: string;
  [field: string]: unknown;
};

export type PlexOptions = {
  /**
   * Your app's name. Plex shows it when asking people to approve the sign-in, and in their list of
   * authorized devices.
   */
  product: string;
  /**
   * Identifies your app to Plex. It is public, and must be unique to your app and never change.
   *
   * @default a value derived from your Better Auth secret
   */
  clientIdentifier?: string;
  /** Your app's version, shown in the person's list of authorized devices. */
  version?: string;
  /**
   * The platform shown in the person's list of authorized devices.
   *
   * @default "Web"
   */
  platform?: string;
  /**
   * How long to wait for each request to Plex, in milliseconds.
   *
   * @default 10000
   */
  requestTimeout?: number;
  /** Only let people sign in if they already have a user. */
  disableSignUp?: boolean;
  /** Only create users when sign-in is called with `requestSignUp: true`. */
  disableImplicitSignUp?: boolean;
  /** Replace the user's name, email and image with the ones from Plex on every sign-in. */
  overrideUserInfoOnSignIn?: boolean;
  /** Change or add user fields based on the Plex profile. */
  mapProfileToUser?: (profile: PlexProfile) => PlexMappedUser | Promise<PlexMappedUser>;
};
