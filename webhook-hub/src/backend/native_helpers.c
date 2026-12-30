#define _GNU_SOURCE
#include <moonbit.h>
#include <regex.h>
#include <stdint.h>
#include <string.h>
#include <time.h>

/*
 * Return local minutes-of-day [0, 1439] for the given Unix timestamp in seconds,
 * respecting the container's TZ environment variable.
 */
int32_t webhook_hub_local_minutes_of_day(int64_t unix_sec) {
  time_t t = (time_t)unix_sec;
  struct tm lt;
  tzset();
  if (localtime_r(&t, &lt) == NULL) {
    return 0;
  }
  return (int32_t)(lt.tm_hour * 60 + lt.tm_min);
}

/*
 * Case-insensitive POSIX Extended Regular Expression match.
 * Returns 1 if matched, 0 otherwise (including invalid regex patterns).
 */
int32_t webhook_hub_regex_match_icase(moonbit_bytes_t pattern, moonbit_bytes_t text) {
  if (pattern == NULL || text == NULL) {
    return 0;
  }
  regex_t re;
  int rc = regcomp(&re, (const char *)pattern, REG_EXTENDED | REG_ICASE | REG_NOSUB);
  if (rc != 0) {
    return 0;
  }
  int matched = (regexec(&re, (const char *)text, 0, NULL, 0) == 0) ? 1 : 0;
  regfree(&re);
  return matched;
}
