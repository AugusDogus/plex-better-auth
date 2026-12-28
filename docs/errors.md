# Errors

## Before leaving your app

`signIn.social` and `linkSocial` return these as `error.code`.

| Code                            | What to do                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `PLEX_UNAVAILABLE`              | Plex is down or too slow. Ask the person to try again.                       |
| `INVALID_CALLBACK_URL`          | `callbackURL` is on another site. Add that site to `trustedOrigins`.         |
| `PLEX_CALLBACK_URL_NOT_ALLOWED` | `callbackURL` is one of Better Auth's own endpoints. Use a page in your app. |

## Coming back from Plex

These arrive at `errorCallbackURL` as `?error=`. Your server log has more detail.

| Code                                       | What happened                                                                                                          |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `invalid_code`                             | The sign-in wasn't approved on Plex, or Plex couldn't be reached.                                                      |
| `unable_to_get_user_info`                  | Plex approved it but didn't return the person's profile.                                                               |
| `state_mismatch`                           | It expired, was already used, or finished in another browser. Check that `BETTER_AUTH_URL` is the address people open. |
| `email_not_found`                          | The Plex account [has no email](accounts.md#accounts-without-an-email).                                                |
| `account_not_linked`                       | The email [belongs to an existing user](accounts.md#when-the-email-already-belongs-to-a-user).                         |
| `email_does_not_match`                     | The Plex account being linked has a different email from the user.                                                     |
| `unable_to_link_account`                   | Plex hasn't verified the account's email, or account linking is off.                                                   |
| `account_already_linked_to_different_user` | Another user has already linked this Plex account.                                                                     |
| `signup_disabled`                          | There's no user yet and sign-up is off.                                                                                |
| `BANNED_USER`                              | The user is banned through Better Auth's admin plugin.                                                                 |

## In the browser

`PLEX_TOKEN_IS_SERVER_ONLY` means a page called `getAccessToken` for a Plex account. [Call Plex from your server](calling-plex.md) instead.

## On the server

`plex.fetch only sends requests to Plex` means it was given a full URL on another site. Use a path such as `/api/v2/user`, or the global `fetch` if you meant to call something else.
