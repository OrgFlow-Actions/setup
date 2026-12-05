/*
** This module is the action's main entry point.
*/

import * as core from "@actions/core";
import { install } from "./lib/install";
import { createEncryptionKey, saveEncryptionKey, usesLegacyEncryptionKey, saveSalesforceCredentials, setDefaultStack, setAccessToken } from "./lib/cli";
import { setCommitterEmail, setCommitterName, configureGitAuthentication } from "./lib/git";
import { setDiagnostics } from "./lib/diag";

export async function run()
{
	try
	{
		// Gather and validate input:

		const versionSpec = core.getInput("version");

		const includePrerelease =
			core.getInput("include-prerelease") ? // getBooleanInput() will throw if input is not present, so guard against that
				core.getBooleanInput("include-prerelease") :
				false;

		const skipInstall =
			core.getInput("skip-install") ? // getBooleanInput() will throw if input is not present, so guard against that
				core.getBooleanInput("skip-install") :
				false;

		const accessToken = core.getInput("access-token");
		if (!accessToken)
		{
			core.setFailed("Input value 'access-token' is required.");
		}

		const salesforceUsername = core.getInput("salesforce-username");
		const salesforcePassword = core.getInput("salesforce-password");
		if (!!salesforceUsername !== !!salesforcePassword)
		{
			core.setFailed("Either both or neither of inputs 'salesforce-username' and 'salesforce-password' must have a value.");
		}

		const gitUsername = core.getInput("git-username");
		const gitPassword = core.getInput("git-password");
		const gitCommitterName = core.getInput("git-committer-name");
		const gitCommitterEmail = core.getInput("git-committer-email");
		if (gitUsername && !gitPassword)
		{
			core.setFailed("Input value 'git-username' must only be used when also using 'git-password'.");
		}

		const stackName = core.getInput("stack-name");
		if (!stackName && salesforcePassword)
		{
			core.setFailed("Input value 'stack-name' is required when saving Salesforce credentials.");
		}
		if (!stackName && gitPassword)
		{
			core.setFailed("Input value 'stack-name' is required when saving Git credentials.");
		}

		const encryptionKeyInput = core.getInput("encryption-key");
		const logFileName = core.getInput("log-file-name");
		const logLevel = core.getInput("log-level");

		if (process.exitCode === core.ExitCode.Failure)
		{
			// Don't proceed if input validation failed.
			return;
		}

		// Configure diagnostics for use during this action:
		setDiagnostics("setup.log", logLevel);

		// Download and install:

		const installedVersion = await core.group("Install", () => install(versionSpec, includePrerelease, skipInstall));

		core.setOutput("version", installedVersion);

		// Encryption key commands and flags were removed in OrgFlow CLI 4.0.1.
		const legacyEncryption = usesLegacyEncryptionKey(installedVersion);
		if (legacyEncryption && encryptionKeyInput && encryptionKeyInput.length !== 64)
		{
			core.setFailed("Input value 'encryption-key' must consist of 64 hexadecimal characters if specified.");
			return;
		}

		// Validate and save access token:

		await core.group("Set access token", () => setAccessToken(accessToken));

		let encryptionKey: string | undefined;
		if (legacyEncryption)
		{
			encryptionKey = await core.group("Save encryption key", async () =>
			{
				const key = encryptionKeyInput || await createEncryptionKey(installedVersion);

				core.setSecret(key); // Mask encryption key in logs
				core.setOutput("encryption-key", key);

				if (stackName)
				{
					await saveEncryptionKey(key, stackName);
				}

				return key;
			});
		}
		else if (encryptionKeyInput)
		{
			core.warning("Input 'encryption-key' is ignored by OrgFlow CLI 4.0.1 and later. The 'encryption-key' output is not set.");
		}

		// Save Salesforce credentials:

		if (salesforcePassword)
		{
			await core.group("Save Salesforce credentials", () => saveSalesforceCredentials(salesforceUsername, salesforcePassword, stackName));
		}

		// Configure Git authentication and committer signature:

		if (gitPassword)
		{
			await core.group("Configure Git authentication", () => configureGitAuthentication(gitUsername, gitPassword, stackName, encryptionKey));
		}

		if (gitCommitterName || gitCommitterEmail)
		{
			await core.group("Configure Git committer", async () =>
			{
				if (gitCommitterName)
				{
					await setCommitterName(gitCommitterName);
				}

				if (gitCommitterEmail)
				{
					await setCommitterEmail(gitCommitterEmail);
				}
			});
		}

		// Set default stack:

		if (stackName)
		{
			await core.group("Set default stack", () => setDefaultStack(stackName));
		}

		// Configure diagnostics for subsequent steps:
		setDiagnostics(logFileName, logLevel);
	}
	catch (error)
	{
		core.setFailed(error.message);
	}
}

run();