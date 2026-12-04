---
version: 1
title: Hosts and business sites
description: What each free host allows, including the rules for business and commercial sites.
section: start
order: 5
---

Goodfellow sites are static files, so they can be hosted anywhere that serves files (see [Host anywhere](/docs/any-host)); the setup files Goodfellow writes are for the six hosts below, which have free plans.

Free plans have limits worth knowing about. These are the hosts' rules, not Goodfellow's, and they change, so check the links before deciding. Last checked in October 2026.

## Which to choose

We recommend keeping the site on GitLab and publishing it with GitLab Pages, whatever the site is for. The [setup page](/new-site) starts with that.

- **Editors sign in with GitLab** once the admin panel is registered with GitLab, which Site Settings' Security tab walks you through in a few minutes; until then, they paste a token. Sign in with GitHub needs a [sign-in service](/docs/sign-in-service) someone runs; without one, GitHub editors paste a token.
- **No other account:** GitLab Pages publishes business sites and private projects for free, where on GitHub those need Cloudflare Pages and an account there.
- **Scheduled changes go live on time,** where on GitHub they go live within the hour ([Scheduling](/docs/scheduling)).

Its limits:

- **400 build minutes a month,** shared by every project in the account or group. A publish or an update takes a few minutes, the site is rebuilt overnight only when something changed, and a publish made while the site is still building cancels that build, so that's enough for most sites, but a busy one, or several sites in one group, can run out, and then nothing is published until the next month. Such a site can keep its files on GitLab and be built by [Cloudflare Pages](#cloudflare-pages) instead.
- **Up to 5 people** in a private group or account.
- **New accounts may be asked to verify** a phone number or card before GitLab runs their first build.
- **Editors' sign-in reaches every project they can change,** where GitHub's sign-in service gives a token for the site's repository alone, so keep editors' GitLab accounts to the sites they edit.

GitHub suits a site whose editors already use GitHub, or one with a developer who prefers it, and Bitbucket one whose organization already keeps its work there.

| On the free plan | GitHub Free | GitLab Free | Bitbucket Free |
|---|---|---|---|
| Free static hosting | GitHub Pages, public repositories only; or Cloudflare Pages, Cloudflare Workers, or Netlify, public or private | GitLab Pages, Cloudflare Pages, Cloudflare Workers, or Netlify, public or private | Vercel only, for non-commercial sites |
| Editors | Unlimited collaborators | Up to 5 users in a private group or account; unlimited if public | Up to 5 users in a workspace |
| Build minutes | Unlimited for public repositories, 2,000 a month for private | 400 a month (or build on Cloudflare Pages or Vercel instead) | 50 a month for Pipelines (Vercel builds the site itself) |
| Sign-in | Personal access token (fine-grained, or classic for collaborators), or Sign in with GitHub with a [sign-in service](/docs/sign-in-service) you run | One-click sign-in (OAuth) or personal access token | One-click sign-in (OAuth, about two hours at a time), repository access token or Atlassian API token |

## Bitbucket

Sites stored on [Bitbucket Cloud](https://bitbucket.org) are built and put online by Vercel: Bitbucket's own static websites have one address for each workspace and no domains of their own, and Cloudflare Pages doesn't build from Bitbucket. Bitbucket's free plan ([Bitbucket plans](https://www.atlassian.com/software/bitbucket/pricing)):

- **Up to 5 users** in a workspace, each with their own Atlassian account.
- **50 build minutes a month** for Bitbucket Pipelines, which run the nightly check for [updates](/docs/updates), plugins' [tasks](/docs/plugins#tasks) and writing `package-lock.json` when a plugin is installed. Vercel builds the site itself, so publishing uses none. The nightly check takes about a minute when nothing changed, so it fits. [Scheduled changes](/docs/scheduling) only ask Vercel to rebuild, at their time, which takes seconds.
- **Vercel's free plan is for non-commercial sites** (see below), so a business site on Bitbucket needs Vercel's paid plan.

The [setup page](/new-site) doesn't offer Bitbucket; make the site with `npm create goodfellow@latest -- --bitbucket your-workspace/your-site` ([Put it online](/docs/put-it-online)).

## Cloudflare Pages

[Cloudflare Pages](https://pages.cloudflare.com) builds sites from repositories on GitHub and GitLab, public or private. Its free plan's limits ([Pages limits](https://developers.cloudflare.com/pages/platform/limits/)):

- **500 builds a month**, one at a time, each up to 20 minutes. Each publish, overnight rebuild, and scheduled change that comes due is one build; the site is rebuilt overnight only when something changed.
- **20,000 files**, each up to 25 MiB.
- **2,000 redirects** in the `_redirects` file the build writes, two for each old address, so about 1,000 old addresses; past that, the build says so, and the pages it writes at old addresses handle the rest.
- **Domains:** a subdomain, such as `www.example.org`, can keep its DNS where it is, with a CNAME record; the domain itself, such as `example.org`, has to use Cloudflare's nameservers, or redirect to the subdomain through your registrar or a redirect service. See [Custom domains](/docs/custom-domains#sites-on-cloudflare-pages).

Cloudflare can't build on a schedule, so the site's nightly check, which installs updates and rebuilds it only when something changed, and its hourly check for scheduled changes run on GitHub Actions or GitLab CI, and ask Cloudflare to rebuild the site through its deploy hook. On a private GitHub repository, the hourly check uses about 720 of the free plan's 2,000 minutes a month; delete `.github/workflows/scheduled.yml` to have scheduled changes go live with the nightly rebuild instead.

## Cloudflare Workers

[Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/) also builds sites from repositories on GitHub and GitLab, public or private, with Workers Builds, and serves the files the build writes, without running any code of the site's own. Cloudflare recommends it over Pages for new projects. Its free plan's limits ([Workers Builds limits](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/), [static assets limits](https://developers.cloudflare.com/workers/platform/limits/)):

- **3,000 build minutes a month**, one build at a time, each up to 20 minutes. A publish takes about a minute.
- **20,000 files**, each up to 25 MiB. Requests for the site's files are free and unlimited.
- **2,000 redirects** in `_redirects`, as on Cloudflare Pages, and **100 header rules** in `_headers`, which the build stays within.
- **Domains:** a domain, or a subdomain such as `www.example.org`, has to use Cloudflare's nameservers; unlike Pages, a subdomain can't keep its DNS at your registrar. See [Custom domains](/docs/custom-domains#sites-on-cloudflare-workers).

Its setup has `wrangler.jsonc`, which names the Worker and the folder it serves, and Wrangler in `package.json`, which deploys the site at the end of each build. The nightly check and the hourly check for scheduled changes are the same as on Cloudflare Pages, asking through the Worker's deploy hook. A site whose content is kept in a [repository of its own](/docs/content-repository) can't be on Cloudflare Workers yet.

In our timing of the same site, a publish went live in about 53 seconds on Cloudflare Pages with its build cache on and about 58 on Workers, where most of the difference was Workers taking longer to start the build. GitHub Pages took about 40 to 50 seconds, and Cloudflare clears its copies of the site's pages as soon as it's published, where GitHub Pages lets browsers and its network keep them for up to 10 minutes.

## Netlify

[Netlify](https://www.netlify.com) builds sites from repositories on GitHub and GitLab, public or private. Its free plan, for accounts made since September 4, 2025, counts everything in credits: 300 a month, a hard limit ([Netlify pricing](https://www.netlify.com/pricing/)):

- **15 credits for each production deploy,** which every publish, overnight rebuild, and scheduled change that comes due is, so about **20 a month** if the site used nothing else. Failed deploys, and builds Netlify skips, such as drafts', cost nothing.
- **20 credits for each GB** visitors download, and 2 for each 10,000 requests.
- **When the credits run out, every site on the account is paused** until the next month, and visitors see "Site not available". Free plans can't buy more.

So a free Netlify site suits one that's published a few times a week, not one edited every day: keep changes in a [draft](/docs/publishing#drafts) and publish them together, which is one deploy. Accounts made before September 4, 2025 keep Netlify's older limits, counted in build minutes and bandwidth instead.

Netlify, like Cloudflare, can't build on a schedule, so the site's nightly check and its hourly check for scheduled changes run on GitHub Actions or GitLab CI, and ask Netlify to rebuild the site through its build hook. An [admin address](/docs/custom-domains#an-admin-address) works on Netlify, as on GitLab Pages: Netlify can't send rules for one address, so the script every page starts with is what keeps the site's pages from it.

## Business and commercial sites

- **GitHub Pages** isn't for running an online business, a shop, or any site mainly for selling things or software as a service ([GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)). It also shouldn't handle passwords or card numbers.
- **Vercel's free Hobby plan** is for personal, non-commercial use only. Vercel counts a site as commercial if anyone involved in making it gains financially, including a developer paid to build or update it, and if it takes payments, advertises products or services for sale, or shows ads. Asking for donations is allowed ([Vercel fair use guidelines](https://vercel.com/docs/limits/fair-use-guidelines#commercial-usage)).
- **GitLab Pages:** we haven't found a rule against business sites on GitLab's free plan, so it's a free option to use for one. Check [GitLab's terms](https://about.gitlab.com/terms/) for your own case.
- **Netlify:** we haven't found a rule against business sites in Netlify's terms or its subscription agreement either, but its free plan's credits limit how often the site can be published (see [Netlify](#netlify)).
- **Cloudflare Pages and Workers:** we haven't found a rule against business sites on Cloudflare's free plan either, so it's the free option for a business site kept on GitHub, private or not. Its terms ask free plans to serve video and other large files through one of its paid services ([Cloudflare's terms](https://www.cloudflare.com/service-specific-terms-application-services/)), so put videos on YouTube or Vimeo and show them with the [Video block](/docs/built-in-blocks#video); the media library says so on a Cloudflare site with uploaded videos.

## GitHub sign-in for several editors

GitHub doesn't let collaborators on someone else's personal repository use fine-grained tokens, so put the repository in a free GitHub organization and add editors as members; otherwise collaborators need a classic token. Sign in with GitHub, through a [sign-in service](/docs/sign-in-service) you run, works for every editor. See [Editors and sign-in](/docs/sign-in).
