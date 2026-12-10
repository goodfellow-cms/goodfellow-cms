import {
  type EditorList,
  type EditorRole,
  EditorsError,
  GitApiError,
  type SiteEditor,
  type SiteEditors,
} from "@goodfellow-cms/core";
import { type ApiOptions, gitlabJson, gitlabRequest } from "./api.js";

/** GitLab's roles: Developer, Maintainer, and Owner. */
const DEVELOPER = 30;
const MAINTAINER = 40;

interface Member {
  id: number;
  username: string;
  name?: string;
  avatar_url?: string;
  access_level: number;
}

interface Invitation {
  invite_email: string;
  access_level: number;
}

interface ProtectedBranch {
  push_access_levels?: Array<{ id?: number; access_level: number | null; deploy_key_id?: number | null }>;
  merge_access_levels?: Array<{ id?: number; access_level: number | null }>;
}

const MEMBER = "member:";
const INVITATION = "invitation:";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME = /^[\w][\w.-]*$/;

/**
 * Where an editor's access is, from their id as the list gave it. The id
 * comes from the admin panel, so one that isn't a member's number or an
 * invitation's address is refused rather than put in the address,
 * where `..` would reach the project itself.
 */
function editorPath(base: string, id: string): string {
  if (id.startsWith(INVITATION)) {
    const email = id.slice(INVITATION.length);
    // Any address GitLab took, `admin@localhost` on GitLab of one's own too: one `@` keeps out `.` and `..`, and
    // encoding keeps the rest in its part of the address.
    if (email.includes("@")) return `${base}/invitations/${encodeURIComponent(email)}`;
  } else if (id.startsWith(MEMBER) && /^\d+$/.test(id.slice(MEMBER.length))) {
    return `${base}/members/${id.slice(MEMBER.length)}`;
  }
  throw new EditorsError("invalid", "That isn't one of the site's editors.");
}

function roleOf(level: number): EditorRole {
  if (level >= MAINTAINER) return "owner";
  return level >= DEVELOPER ? "editor" : "viewer";
}

function levelOf(role: Exclude<EditorRole, "viewer">): number {
  return role === "owner" ? MAINTAINER : DEVELOPER;
}

function notAllowed(error: unknown): never {
  if (error instanceof GitApiError && (error.status === 401 || error.status === 403)) {
    throw new EditorsError("not-allowed", "Changing editors on GitLab needs the Maintainer role in the project.");
  }
  throw error;
}

/**
 * The project's members. Editors are Developers, and owners Maintainers,
 * who can also add and remove members. GitLab protects the main branch so
 * only Maintainers can publish to it, until `letEditorsPublish()` lets
 * Developers publish too.
 */
export function gitlabEditors(api: ApiOptions, project: string, branch: string, username: string): SiteEditors {
  const id = encodeURIComponent(project);
  const base = `/projects/${id}`;
  const protectedPath = `${base}/protected_branches/${encodeURIComponent(branch)}`;

  async function all<T>(path: string): Promise<T[]> {
    const found: T[] = [];
    for (let page = 1; page <= 10; page++) {
      const items = await gitlabJson<T[]>(api, `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
      found.push(...items);
      if (items.length < 100) break;
    }
    return found;
  }

  return {
    invitesByEmail: true,

    async list(): Promise<EditorList> {
      const [everyone, direct] = await Promise.all([
        all<Member>(`${base}/members/all`),
        all<Member>(`${base}/members`),
      ]);
      const own = new Set(direct.map((member) => member.id));
      const self = everyone.find((member) => member.username.toLowerCase() === username.toLowerCase());
      const manage = (self?.access_level ?? 0) >= MAINTAINER;
      const invitations = manage ? await all<Invitation>(`${base}/invitations`).catch(() => []) : [];
      const protection = await gitlabRequest(api, protectedPath, { allow: [404] });
      const levels = protection.ok ? (((await protection.json()) as ProtectedBranch).push_access_levels ?? []) : [];
      const editorsCanPublish =
        !protection.ok ||
        levels.some(
          (level) => level.access_level !== null && level.access_level > 0 && level.access_level <= DEVELOPER,
        );

      return {
        editors: [
          ...everyone.map((member) => ({
            id: `${MEMBER}${member.id}`,
            login: member.username,
            name: member.name,
            avatarUrl: member.avatar_url,
            role: roleOf(member.access_level),
            ...(!own.has(member.id) && { inherited: true }),
            ...(member.id === self?.id && { self: true }),
          })),
          ...invitations.map(
            (invitation): SiteEditor => ({
              id: `${INVITATION}${invitation.invite_email}`,
              email: invitation.invite_email,
              role: roleOf(invitation.access_level),
              invited: true,
            }),
          ),
        ],
        manage: manage ? "yes" : "no",
        editorsCanPublish,
      };
    },

    async invite(who, role) {
      const name = who.trim().replace(/^@/, "");
      if (name.includes("@")) {
        if (!EMAIL.test(name)) throw new EditorsError("invalid", "That isn't an email address.");
        const result = await gitlabJson<{ status: string; message?: Record<string, string> | string }>(
          api,
          `${base}/invitations`,
          { method: "POST", body: { email: name, access_level: levelOf(role) } },
        ).catch(notAllowed);
        if (result.status !== "success") {
          const message = typeof result.message === "string" ? result.message : Object.values(result.message ?? {})[0];
          if (/already/i.test(message ?? "")) throw new EditorsError("already", "They've already been invited.");
          throw new EditorsError("invalid", `GitLab didn't accept the invitation: ${message ?? result.status}`);
        }
        return;
      }
      if (!USERNAME.test(name)) throw new EditorsError("invalid", "That isn't a GitLab username or email address.");
      const [user] = await gitlabJson<Array<{ id: number }>>(api, `/users?${new URLSearchParams({ username: name })}`);
      if (!user) throw new EditorsError("not-found", `There's no GitLab account named ${name}.`);
      try {
        await gitlabRequest(api, `${base}/members`, {
          method: "POST",
          body: { user_id: user.id, access_level: levelOf(role) },
        });
      } catch (error) {
        if (error instanceof GitApiError && error.status === 409) {
          throw new EditorsError("already", `${name} already edits the site.`);
        }
        notAllowed(error);
      }
    },

    async setRole(editor, role) {
      await gitlabRequest(api, editorPath(base, editor.id), {
        method: "PUT",
        body: { access_level: levelOf(role) },
      }).catch(notAllowed);
    },

    async remove(editor) {
      await gitlabRequest(api, editorPath(base, editor.id), { method: "DELETE" }).catch(notAllowed);
    },

    async letEditorsPublish() {
      // GitLab's free plan can only choose who may push when a branch is protected, so the
      // branch's protection lets Developers push and nobody force-push. Developers may merge
      // too, which adding pipeline schedules for scheduled changes needs.
      const read = async () => {
        const answer = await gitlabRequest(api, protectedPath, { allow: [404] }).catch(notAllowed);
        return answer.ok ? ((await answer.json()) as ProtectedBranch) : undefined;
      };
      const developersMay = (protection: ProtectedBranch | undefined) =>
        !protection ||
        (["push_access_levels", "merge_access_levels"] as const).every((kind) =>
          (protection[kind] ?? []).some(
            (level) => level.access_level !== null && level.access_level > 0 && level.access_level <= DEVELOPER,
          ),
        );
      const protect = (level: number, keys: number[] = []) =>
        gitlabRequest(api, `${base}/protected_branches`, {
          method: "POST",
          body: {
            name: branch,
            push_access_level: level,
            merge_access_level: level,
            allow_force_push: false,
            ...(keys.length > 0 && { allowed_to_push: keys.map((id) => ({ deploy_key_id: id })) }),
          },
        });
      const current = await read();
      if (!current) {
        await protect(DEVELOPER).catch(notAllowed);
        return;
      }
      if (developersMay(current)) return;
      // In one change where GitLab can (15.6 and later), so the branch is never left unprotected:
      // Developers' levels in, the others out, keeping the deploy key the nightly update publishes with.
      const swap = (levels: ProtectedBranch["push_access_levels"] = []) => [
        { access_level: DEVELOPER },
        ...levels.flatMap((level) =>
          level.id === undefined || level.deploy_key_id ? [] : [{ id: level.id, _destroy: true }],
        ),
      ];
      const patched = await gitlabRequest(api, protectedPath, {
        method: "PATCH",
        body: {
          allow_force_push: false,
          allowed_to_push: swap(current.push_access_levels),
          allowed_to_merge: swap(current.merge_access_levels),
        },
        allow: [400, 404, 405, 422],
      }).catch(notAllowed);
      if (patched.ok && developersMay(await read())) return;
      // Older GitLab: the protection is removed and made again, with the deploy keys that could push, then checked.
      const keys = (current.push_access_levels ?? []).flatMap((level) =>
        level.deploy_key_id ? [level.deploy_key_id] : [],
      );
      await gitlabRequest(api, protectedPath, { method: "DELETE", allow: [404] }).catch(notAllowed);
      try {
        await protect(DEVELOPER, keys);
      } catch (error) {
        // Put the protection back as it was, rather than leave the branch unprotected.
        await protect(MAINTAINER, keys).catch(() => undefined);
        notAllowed(error);
      }
      const after = await read();
      if (!after || !developersMay(after)) {
        if (!after) await protect(MAINTAINER, keys).catch(() => undefined);
        throw new Error("GitLab didn't keep the main branch's new protection. Try again.");
      }
      const kept = new Set((after.push_access_levels ?? []).map((level) => level.deploy_key_id));
      if (keys.some((key) => !kept.has(key))) {
        throw new Error(
          "GitLab protected the main branch again without the key nightly updates publish with. Turn on updates again on the Updates screen.",
        );
      }
    },
  };
}
