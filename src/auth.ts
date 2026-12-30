import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import type { Provider } from "next-auth/providers";
import { getDb } from "@/lib/db";
import { emailCodeEnabled, verifyStaffCode } from "@/lib/services/staff-login";
import { redeemSsoToken } from "@/lib/services/hris";
import { sameCompanySite } from "@/lib/hris/hosts";

/**
 * Sign-in is through the company's Microsoft 365 or Google Workspace accounts, or by a one-time code sent to
 * the person's work email (for mail on cPanel or similar; on when SMTP_HOST or SMTP_URL is set). There is no self sign-up: an administrator must create the user first (Admin → Users),
 * and a deactivated user is refused at once (the session is re-checked on every request).
 */

const HOUR = 60 * 60;
const DAY = 24 * HOUR;
/** Without "Keep me signed in". */
const SESSION_HOURS = 12;
/** With "Keep me signed in". */
const REMEMBER_DAYS = 30;

export const devLoginEnabled =
  process.env.NODE_ENV !== "production" && process.env.AUTH_DEV_LOGIN === "true";

const providers: Provider[] = [];

if (process.env.AUTH_MICROSOFT_ENTRA_ID_ID) {
  providers.push(
    MicrosoftEntraID({
      clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      issuer: process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER,
    }),
  );
}

if (process.env.AUTH_GOOGLE_ID) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      authorization: process.env.AUTH_GOOGLE_HD
        ? { params: { hd: process.env.AUTH_GOOGLE_HD } }
        : undefined,
    }),
  );
}

if (emailCodeEnabled()) {
  providers.push(
    Credentials({
      id: "email-code",
      name: "Email code",
      credentials: {
        email: { label: "Email", type: "email" },
        code: { label: "Code", type: "text" },
        remember: { label: "Keep me signed in", type: "text" },
      },
      async authorize(credentials) {
        const user = await verifyStaffCode(String(credentials?.email ?? ""), String(credentials?.code ?? ""));
        return user ? { id: user.id, email: user.email, name: user.fullName, remember: credentials?.remember === "1" } : null;
      },
    }),
  );
}

// A one-time pass from the CRM (see /api/hris/sso), so a signed-in CRM user opens the HRIS without signing in again.
providers.push(
  Credentials({
    id: "hris-sso",
    name: "LSRE CRM",
    credentials: { token: { label: "Pass", type: "text" } },
    async authorize(credentials) {
      const user = await redeemSsoToken(String(credentials?.token ?? ""));
      return user ? { id: user.id, email: user.email, name: user.fullName } : null;
    },
  }),
);

if (devLoginEnabled) {
  providers.push(
    Credentials({
      id: "dev",
      name: "Development",
      credentials: { email: { label: "Email", type: "email" } },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").toLowerCase();
        const user = await findActiveUserByEmail(email);
        return user ? { id: user.id, email: user.email, name: user.fullName } : null;
      },
    }),
  );
}

export const configuredProviders = {
  microsoft: Boolean(process.env.AUTH_MICROSOFT_ENTRA_ID_ID),
  google: Boolean(process.env.AUTH_GOOGLE_ID),
  emailCode: emailCodeEnabled(),
  dev: devLoginEnabled,
};

async function findActiveUserByEmail(email: string) {
  if (!email) return undefined;
  return getDb()
    .selectFrom("users")
    .select(["id", "email", "fullName"])
    .where("email", "=", email)
    .where("isActive", "=", true)
    .executeTakeFirst();
}

const config: NextAuthConfig = {
  providers,
  // The cookie may live 30 days; each session carries its own end ("until"), checked in the jwt callback.
  session: { strategy: "jwt", maxAge: REMEMBER_DAYS * DAY },
  pages: { signIn: "/en/login", error: "/en/login" },
  callbacks: {
    // After signing in, people may go on to the HRIS or the CRM address of the same company domain.
    redirect({ url, baseUrl }) {
      if (url.startsWith("/")) return `${baseUrl}${url}`;
      if (sameCompanySite(url, baseUrl)) return url;
      if (process.env.NODE_ENV !== "production" && /^https?:\/\//.test(url)) return url;
      return baseUrl;
    },
    async signIn({ user, account, profile }) {
      const email = String(user.email ?? profile?.email ?? "").toLowerCase();
      if (account?.provider === "google" && process.env.AUTH_GOOGLE_HD) {
        if ((profile as { hd?: string } | undefined)?.hd !== process.env.AUTH_GOOGLE_HD) return false;
      }
      const dbUser = await findActiveUserByEmail(email);
      if (!dbUser) return false;
      if (account && account.type !== "credentials" && account.providerAccountId) {
        await getDb()
          .updateTable("users")
          .set({ ssoSubject: `${account.provider}:${account.providerAccountId}` })
          .where("id", "=", dbUser.id)
          .where("ssoSubject", "is", null)
          .execute();
      }
      await getDb()
        .insertInto("auditLog")
        .values({ userId: dbUser.id, action: "login", entityType: "user", entityId: dbUser.id })
        .execute();
      return true;
    },
    async jwt({ token, user }) {
      if (user?.email) {
        const dbUser = await findActiveUserByEmail(user.email.toLowerCase());
        if (dbUser) token.uid = dbUser.id;
        const remember = (user as { remember?: boolean }).remember === true;
        token.until = Date.now() + (remember ? REMEMBER_DAYS * DAY : SESSION_HOURS * HOUR) * 1000;
        return token;
      }
      // Sessions from before "until" existed end 12 hours after sign-in.
      const until = typeof token.until === "number" ? token.until : ((token.iat as number | undefined) ?? 0) * 1000 + SESSION_HOURS * HOUR * 1000;
      return Date.now() < until ? token : null;
    },
    session({ session, token }) {
      if (token.uid && session.user) session.user.id = String(token.uid);
      return session;
    },
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth(config);
