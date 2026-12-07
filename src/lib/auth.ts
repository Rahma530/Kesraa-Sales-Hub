import { NextAuthOptions } from "next-auth";
import { Role } from "@/lib/enums";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { isLoginLocked, recordFailedLogin, clearLoginAttempts } from "@/lib/login-rate-limit";

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // 8h — reasonable for internal staff tool
  pages: {
    signIn: "/login",
  },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        username: { label: "Username", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.username || !credentials?.password) return null;

        const { locked, retryAfterMs } = isLoginLocked(credentials.username);
        if (locked) {
          const minutes = Math.ceil((retryAfterMs ?? 0) / 60000);
          throw new Error(
            `Too many failed login attempts. Please try again in ${minutes} minute(s).`
          );
        }

        const user = await prisma.user.findUnique({
          where: { username: credentials.username },
        });

        if (!user || !user.isActive) {
          recordFailedLogin(credentials.username);
          return null;
        }

        if (!user.passwordHash) {
          throw new Error(
            "This account hasn't been activated yet. Please use your invite link to set a password first."
          );
        }

        const isValid = await bcrypt.compare(credentials.password, user.passwordHash);
        if (!isValid) {
          recordFailedLogin(credentials.username);
          return null;
        }

        clearLoginAttempts(credentials.username);

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role as Role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id;
        session.user.role = token.role;
      }
      return session;
    },
  },
};
