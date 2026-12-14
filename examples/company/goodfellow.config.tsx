import { blocks, categories } from "@goodfellow-cms/blocks";
import { defineConfig } from "@goodfellow-cms/core";
import { github } from "@goodfellow-cms/github";
import { AccountLinks } from "./blocks/account-links";
import { BuyButton } from "./blocks/buy-button";
import { installedBlocks, installedCategories } from "./blocks/installed";
import { Paywall } from "./blocks/paywall";
import { installedPlugins } from "./plugins/installed";

export default defineConfig({
  // The built-in blocks, those installed from the admin panel's Blocks screen, and the site's own: the Paywall, where
  // a page for members only stops for everyone else (lib/site.ts), and the Buy button, which sells a subscription, or
  // something bought once, through Stripe (lib/stripe.ts), and the Sign-in and account links, for the header.
  blocks: { ...blocks, ...installedBlocks, Paywall, BuyButton, AccountLinks },
  categories: {
    ...categories,
    ...installedCategories,
    company: { title: "Members & payments", components: ["Paywall", "BuyButton", "AccountLinks"] },
  },

  // Plugins installed from the admin panel's Plugins screen. Add your own here too,
  // e.g. `plugins: [...installedPlugins, storage]`.
  plugins: installedPlugins,

  // Where the content is stored: a repository of its own, so the server's token can change the content but never
  // the code it runs. Editors sign in with the site's own accounts (lib/auth.ts), and the server publishes for them.
  backend: github({ repo: "your-name/your-site-content", contentOnly: true }),
});
