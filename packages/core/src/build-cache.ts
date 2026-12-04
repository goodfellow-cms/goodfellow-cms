/**
 * Where builds keep what later builds can use again, such as the smaller
 * copies of the media library's photos (`writeImageSizes()`'s `cache`),
 * where it isn't the build's own folder for it, relative to the site. The
 * starters' GitLab jobs set it, since GitLab restores its cache before
 * `npm ci` empties `node_modules`.
 */
export const CACHE_DIR_VARIABLE = "GOODFELLOW_CACHE_DIR";

/** The folder the starters' GitLab jobs keep their builds' cache in (`CACHE_DIR_VARIABLE`). */
export const GITLAB_BUILD_CACHE = ".goodfellow-cache";
