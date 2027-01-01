"use strict";
const { rm } = require("node:fs/promises");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Chromium subprocesses can finish writing profile files after the parent exits.
// Retry transient filesystem contention, but fail the job on persistent errors.
const transient = new Set(["ENOTEMPTY", "EBUSY", "EPERM"]);
async function removeBrowserFixture(directory, remove = rm, wait = sleep) {
  for (let attempt = 0; ; attempt++) {
    try {
      await remove(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      if (!transient.has(error?.code) || attempt >= 10) throw error;
      await wait(200 * (attempt + 1));
    }
  }
}

module.exports = { removeBrowserFixture };
