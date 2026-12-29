import { blue } from "colorette";
import {
  configureVetraGithubUrl,
  sleep,
} from "../utils/configure-vetra-github-url.js";

export interface VetraSwitchboardUrls {
  verbose: boolean | undefined;
  remoteDrive: string | undefined;
  switchboardPort: number;
  driveUrl: string | undefined;
  previewDriveUrl?: string | null;
  workflowsDriveUrl?: string | null;
}

/** The lines a started Vetra switchboard prints: where it listens and the
 * drives it serves. */
export function printVetraSwitchboardUrls(urls: VetraSwitchboardUrls): void {
  const { verbose, remoteDrive, previewDriveUrl, workflowsDriveUrl } = urls;
  if (verbose) {
    console.log(blue(`Vetra Switchboard: Started successfully`));
    if (remoteDrive) {
      console.log(
        blue(`Vetra Switchboard: Syncing with remote drive: ${remoteDrive}`),
      );
    }
  } else {
    console.log();
    console.log(
      blue(
        `Vetra Switchboard: http://localhost:${urls.switchboardPort}/graphql`,
      ),
    );
    console.log(blue(`   ➜ Drive URL: ${urls.driveUrl}`));
    if (previewDriveUrl) {
      console.log(blue(`   ➜ Preview Drive URL: ${previewDriveUrl}`));
    }
    if (workflowsDriveUrl) {
      console.log(blue(`   ➜ Workflows Drive URL: ${workflowsDriveUrl}`));
    }
  }
}

/** Configure the GitHub URL of the package document in a remote vetra drive. */
export async function configureVetraRemoteDrive(
  switchboardPort: number,
  remoteDrive: string,
  verbose: boolean | undefined,
): Promise<void> {
  // give some time for the drive to process initial strands
  await sleep(3000);

  await configureVetraGithubUrl(switchboardPort, remoteDrive, verbose);

  // give some time for the user to read log messages
  await sleep(2000);
}
