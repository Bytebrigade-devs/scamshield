"use client";

/**
 * M4 checker — where each refusal points.
 *
 * Kept in one place so the message screen and the view switch cannot drift: the sign-in link carries
 * `next` (so `/login` returns the visitor here) plus `from` (so the login page can say why), and the
 * plans link carries `from` (so pricing can say why).
 */
export const SIGN_IN_HREF = "/login?next=%2Fchecker&from=checker";
export const PLANS_HREF = "/pricing?from=checker";
