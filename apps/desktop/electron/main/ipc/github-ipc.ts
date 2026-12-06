/**
 * GitHub account sign-in channel.
 *
 * GitHub's web OAuth flow requires the client secret on a server, which must
 * not ship in the desktop bundle. The first-party sign-in card therefore
 * accepts a personal access token the user creates on GitHub: the main process
 * verifies it against the GitHub API, stores it in Host secure storage under a
 * fixed secret reference, and returns only the non-secret profile
 * (login/name/avatar). The token never crosses back to the renderer.
 */
import { IPC, GITHUB_ACCOUNT_SECRET_REF } from "@trail/shared";
import type { HostProcess } from "../host-process";
import type { Logger } from "../logger";
import type { IpcRegistrar } from "./types";

const GITHUB_USER_URL = "https://api.github.com/user";
const MAX_TOKEN_LENGTH = 255;

export type GithubProfile = {
  id: number;
  login: string;
  name: string;
  avatarUrl: string;
};

type GithubIpcDependencies = {
  registrar: IpcRegistrar;
  getHost: () => HostProcess | null;
  logger: Pick<Logger, "app">;
};

type GithubUserResponse = {
  id?: number;
  login?: string;
  name?: string | null;
  avatar_url?: string;
};

function normalizeToken(input: unknown): string {
  if (typeof input !== "string") return "";
  return input.trim().replace(/\s+/g, "");
}

export function registerGithubIpc({ registrar, getHost, logger }: GithubIpcDependencies): void {
  registrar.handle(IPC.invoke.githubVerifyToken, async (rawToken: unknown) => {
    const token = normalizeToken(rawToken);
    if (!token || token.length > MAX_TOKEN_LENGTH) {
      throw new Error("github_token_invalid");
    }

    let response: Response;
    try {
      response = await fetch(GITHUB_USER_URL, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "trail-desktop",
        },
      });
    } catch {
      throw new Error("github_network_unreachable");
    }

    if (response.status === 401 || response.status === 403) {
      throw new Error("github_token_rejected");
    }
    if (!response.ok) {
      throw new Error(`github_user_failed_${response.status}`);
    }

    const gh = (await response.json().catch(() => null)) as GithubUserResponse | null;
    const login = typeof gh?.login === "string" ? gh.login.trim() : "";
    if (!gh?.id || !login) {
      throw new Error("github_profile_incomplete");
    }

    const host = getHost();
    if (!host) throw new Error("host unavailable");
    await host.call("secrets.set", { secretRef: GITHUB_ACCOUNT_SECRET_REF, value: token });

    const profile: GithubProfile = {
      id: gh.id,
      login,
      name: typeof gh.name === "string" && gh.name.trim() ? gh.name.trim() : login,
      avatarUrl: typeof gh.avatar_url === "string" ? gh.avatar_url : "",
    };

    logger.app("provider", "info", "GitHub account verified", { data: { login: profile.login } });
    return profile;
  });

  registrar.handle(IPC.invoke.githubDisconnect, async () => {
    const host = getHost();
    if (host) {
      await host.call("secrets.delete", { secretRef: GITHUB_ACCOUNT_SECRET_REF });
    }
    return { ok: true };
  });
}
