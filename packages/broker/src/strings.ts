/** Everything the broker's page says, in one place, so it can be reworded or translated. */
export const STRINGS = {
  title: "Sign in",
  loading: "Loading…",
  framed: "This page can't be shown inside another page. Open it on its own.",
  noConfig:
    "This sign-in page isn't set up yet: it needs a broker.json beside it, naming the site it signs in to. See the token broker page in Goodfellow's documentation.",
  signInTitle: "Sign in to edit {site}",
  signInIntro:
    "This page keeps your sign-in and AI keys where the site's pages can't reach them, and shows the admin panel from here.",
  signInRedirect: "Sign in with {host}",
  signInToken: "Or sign in with an access token",
  tokenLabel: "Access token",
  remember: "Stay signed in on this device",
  signInButton: "Sign in",
  signingIn: "Signing in…",
  signInError: "That didn't work: {message}",
  noSiteAddress:
    "The site has no address yet, so there's no admin panel to show. Set its address in Site Settings first, or ask its owner to.",
  badSiteAddress: "The site's address, {address}, isn't one this page can show the admin panel from.",
  sameOrigin:
    "The admin panel is at this page's own address, {address}, where it could read your sign-in. Give the sign-in page an address of its own.",
  pinnedElsewhere:
    "The site's settings say its admin panel is at {address}, but this sign-in page only shows it from {pinned}, as its broker.json says. If you moved the site, change broker.json's admin to the new address.",
  movedTitle: "The admin panel has moved",
  moved:
    "Last time, this page showed the admin panel from {pinned}. The site's settings now say it's at {address}. Only go on if you or another owner changed the site's address: anyone who can edit the site can change its settings, and the page at that address would act as you.",
  movedGoOn: "Go on to {address}",
  signedInAs: "Signed in as {name}",
  showing: "Showing {address}",
  aiKeys: "AI keys",
  signOut: "Sign out",
  adminFrame: "Admin panel",
  confirmTitle: "Publish this?",
  confirmIntro:
    "The admin panel asked to publish changes that need you to say so here, where nothing it runs can say so for you:",
  confirmCode: "The site's code, which runs when the site is built:",
  confirmCustomCode: "Code that runs on the site's pages:",
  confirmMediaCode:
    "Files for the media library that can hold code, such as SVG pictures. Only publish them if you added them yourself:",
  confirmSiteAddress:
    "A new Site address, which is where this page shows the admin panel from. Only publish it if you changed it yourself:",
  confirmUpdate: "Installing Goodfellow {release}, which changes the site's packages.",
  confirmPlugin:
    "Installing the plugin {title} ({name} {release}), whose code is included when the site is built and runs on its pages. It asks to:",
  confirmPluginRemove: "Removing the plugin {name}.",
  confirmThemeEarly: "Updating the theme {name} to {release}.",
  confirmEarly:
    "This installs {release} before it's three days old, skipping the wait that protects against harmful releases, since it says it was built by {repository} ({workflow}), as {from} was. The site's build checks that before it uses it.",
  pluginConnect: "Reach these addresses from the admin panel: {list}",
  pluginFiles: "Read and publish these files: {list}",
  pluginSecrets: "Get these secrets when the site is built: {list}",
  pluginRead: "Read these parts of the site when it's built: {list}",
  pluginWrite: "Write these parts of the built site: {list}",
  pluginBlocks: "Add these blocks: {list}",
  pluginAdmin: "Run in the admin panel, in a frame of its own",
  pluginBuild: "Run steps when the site is built",
  pluginServer: "Answer requests on the site's server, with everything the server can do",
  pluginEditor: "Offer its own page editor, {title}, which is given what's edited in it",
  pluginNothing: "Nothing more",
  confirmEditors: "Giving {who} access to edit the site{role}.",
  confirmEditorsPublish: "Letting the site's editors publish to it.",
  confirmAskTitle: "Allow this?",
  confirmAskIntro:
    "The admin panel asked to do something that needs you to say so here, where nothing it runs can say so for you:",
  confirmEditorsRemove: "Taking away {who}'s access to the site.",
  confirmDomainConnect: "Connecting the domain {domain} to the site.",
  confirmDomainSecure: "Turning on HTTPS for {domain}.",
  confirmDomainSecurePrimary:
    "Turning on HTTPS for {domain}, and sending visitors to it from the site's other addresses, the host's own included.",
  confirmDomainDisconnect: "Removing the domain {domain} from the site.",
  confirmTask:
    "Running the plugin {plugin}'s task {task} with the secrets it was given. Allowing it lets it run again while this page is open.",
  confirmUpdatesSetup: "Changing the site's settings on its host so it can install updates by itself.",
  confirmDiscardDraft: "Throwing away the draft {name}, which can't be undone.",
  confirmCommentsCreate: "Making a public repository, {name}, for visitors' comments, beside the site's.",
  confirmCommentsDiscussions: "Turning on Discussions in {name}, if they're off, for visitors' comments.",
  confirmCommentsDelete: "Deleting a visitor's comment, which can't be undone.",
  confirmPublish: "Publish",
  confirmAllow: "Allow",
  cancel: "Cancel",
  refusedLimits:
    "An owner has limited what you can change on this site, and this publish changes things outside it: {paths}. Submit it for review instead.",
  refusedWorkflow: "The token broker never changes the site's workflows, which run with its secrets: {paths}.",
  refusedUnknown: "The token broker doesn't make this call for the admin panel: {paths}.",
  refusedPlugins:
    "The token broker publishes plugins only where the files the site is built from install the ones their record names: {paths}.",
  refusedRead: "The token broker only reads files by their plain paths, at a published version: {paths}.",
  refusedDomain: "That isn't the site's domain any more. Reload the Domain screen and try again.",
  refusedEditor: "That person isn't among the site's editors any more. Reload the Editors screen and try again.",
  declined: "You chose not to do this.",
  ownerTitle: "Owner token",
  ownerIntro:
    "Create a token that can manage the site, then paste it here. This page keeps it for as long as it's open, and the admin panel never sees it.",
  ownerCreate: "Create a token",
  ownerLabel: "Owner token",
  ownerUse: "Use this token",
  commentsTitle: "GitHub token for comments",
  commentsLabel: "GitHub token",
  commentsIntro:
    "Create a GitHub token that can manage the comments' repository, then paste it here. This page keeps it for as long as it's open, and the admin panel never sees it.",
  aiTitle: "AI keys",
  aiIntro:
    "The AI assistant asks these services through this page, with your keys, so the admin panel never sees them. Leave a service empty to not use it.",
  aiRemember: "Remember these keys on this device",
  aiSave: "Save",
} as const;

export type StringKey = keyof typeof STRINGS;

/** A string with its `{placeholders}` filled in. */
export function t(key: StringKey, values: Record<string, string> = {}): string {
  return STRINGS[key].replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}
