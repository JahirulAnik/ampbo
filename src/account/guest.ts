import { isUntouched, loadProjects, rememberMade, saveProjects, selectProject, type StudioProject } from '../circuit/project';
import { hasStorageProblem } from '../storage';
import { askLogin, getAccount, useAccount } from './account';
// What people can do without logging in: look at everything, and build and run one project at a time.
// Keeping things needs an account: more projects, copies of examples, share links, files and a folder on the PC.
// Nothing a guest built is ever deleted without asking, and projects already in the browser can always be opened.

export const isGuest = () => getAccount().status === 'guest';
export const useGuest = () => useAccount().status === 'guest';

/** They chose to go on with the next mission without keeping the last one: not asked again until the page is loaded again. */
let missionsGoOn = false;

/**
 * Makes room for a new project, then calls `add` with the ids of the projects that go (none when logged in).
 * A guest has room for one: what the app made and nobody changed goes by itself; for their own work the login window asks first.
 */
export function withRoom(next: StudioProject, list: StudioProject[], add: (gone: Set<string>) => void) {
  if (!isGuest()) return add(new Set());
  const put = () => {
    rememberMade(next);
    add(new Set(list.map((p) => p.id)));
  };
  const built = list.filter((p) => !isUntouched(p) && !(missionsGoOn && p.mission && next.mission));
  if (!built.length) return put();
  const old = built[0];
  if (built.length > 1)
    return askLogin({
      title: 'Log in to add another project',
      text: `Without an account there is room for one project, and this browser still has ${built.length} from before. Log in to keep them all and add more. Or delete the ones you do not need under My projects.`,
      project: next,
    });
  const mission = Boolean(old.mission && next.mission);
  const newOne = next.name === old.name ? 'the new one' : `“${next.name}”`;
  askLogin({
    title: mission ? 'Log in to keep what you built' : 'Log in to keep both projects',
    text: mission
      ? `Without an account there is room for one project at a time, so the next mission takes the place of “${old.name}”. Log in and everything you build stays.`
      : `Without an account there is room for one project at a time. Log in and “${old.name}” is saved in your account, with ${newOne} next to it.`,
    project: next,
    instead: {
      text: mission ? 'Or go on without an account. Finished missions stay ticked off.' : `Or go on without an account: ${newOne} takes the place of “${old.name}”, which is deleted.`,
      label: mission ? 'Go on to the next mission' : `Delete “${old.name}” and go on`,
      run: () => {
        if (mission) missionsGoOn = true;
        put();
      },
    },
  });
}

/** Adds a project from another page and opens it in the Workbench. */
export function openInWorkbench(p: StudioProject, go: () => void) {
  withRoom(p, loadProjects(), (gone) => {
    saveProjects([p, ...loadProjects().filter((x) => !gone.has(x.id))]);
    selectProject(p.id);
    go();
  });
}

const FOR_MEMBERS = {
  copy: { title: 'Log in to make your own copy', text: 'Your copy is saved in your account: change it any way you like and open it on any computer.' },
  share: { title: 'Log in to share your project', text: 'With a share link, everyone you send it to gets their own copy of your project.' },
  file: { title: 'Log in to save it on your computer', text: 'With an account you can save projects and code as files, and keep every project in a folder on your PC.' },
  folder: { title: 'Log in to use a folder on this PC', text: 'Every project is then also saved as files in your folder, ready for the Arduino IDE.' },
};

/** Runs something that needs an account. A guest is asked to log in instead. */
export function forMembers(what: keyof typeof FOR_MEMBERS, run: () => void, project?: StudioProject) {
  // when the browser cannot store anything, a file is the only way to keep the work: everyone may save one
  if (!isGuest() || (what === 'file' && hasStorageProblem())) return run();
  askLogin({ ...FOR_MEMBERS[what], project });
}
