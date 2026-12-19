// The signed-in user, available to non-React code (repo, sync).
// In offline-only mode the id is LOCAL_USER_ID until the user signs in.

export const LOCAL_USER_ID = 'local-user';

export type CurrentUser = { id: string; name: string; email: string | null; online: boolean };

let current: CurrentUser = { id: LOCAL_USER_ID, name: 'Me', email: null, online: false };

export function setCurrentUser(u: CurrentUser): void {
  current = u;
}

export function currentUser(): CurrentUser {
  return current;
}
