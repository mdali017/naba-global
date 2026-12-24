export const userStatuses = ["active", "invited", "inactive"] as const;
export type UserStatus = (typeof userStatuses)[number];

export type User = {
  id: string;
  name: string;
  email: string;
  /** "invited" users have not chosen a password yet. */
  status: UserStatus;
  createdAt: string;
  role: { id: string; name: string; systemKey: string | null };
};

export type UserInput = { name: string; email: string; roleId: string };

export type Role = {
  id: string;
  name: string;
  systemKey: string | null;
  permissions: string[];
  userCount: number;
};

export type RoleInput = { name: string; permissions: string[] };

export type PermissionModule = { module: string; actions: string[] };

/** Only sent once, when the link is made. */
export type PasswordLink = { token: string; expiresAt: string };
