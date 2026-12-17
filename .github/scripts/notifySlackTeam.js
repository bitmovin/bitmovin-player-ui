const fs = require('fs');
const { parseChangelogEntry } = require('./parseChangelogEntry.js');

const versionNumber = process.argv[2];
const jobStatus = process.argv[3];
const changelogPath = process.argv[4];
const runId = process.argv[5];

const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL;
if (!slackWebhookUrl) {
  console.error('Missing `SLACK_WEBHOOK_URL` environment variable!');
  process.exit(1);
}

if (jobStatus !== 'success') {
  sendSlackMessage(versionNumber, '');
} else {
  fs.readFile(changelogPath, 'utf8', (err, fileContent) => {
    if (err) {
      throw err;
    }

    let changelogContent;
    try {
      changelogContent = parseChangelogEntry(fileContent);
    } catch (parseError) {
      console.error(`Failed to parse the latest changelog entry for v${versionNumber}.`, parseError);
      changelogContent =
        `Changelog details could not be extracted automatically for v${versionNumber}. ` +
        'Please check CHANGELOG.md in the release tag.';
    }

    sendSlackMessage(versionNumber, changelogContent);
  });
}

function sendSlackMessage(releaseVersion, changelogContent) {
  let payload;
  if (jobStatus === 'success') {
    payload = {
      text: `New Bitmovin Player UI version is released!`,
      attachments: [
        {
          title: `CHANGELOG v${releaseVersion}`,
          color: '#0e7aff',
          fallback: 'Changelog of the newest release should be displayed here',
          text: changelogContent,
          fields: [
            {
              title: 'Version',
              value: `v${releaseVersion}`,
              short: true,
            },
            {
              title: 'Channel',
              value: releaseVersion.includes('-') ? 'pre-release' : 'release',
              short: true,
            },
          ],
        },
      ],
    };
  } else {
    payload = {
      text: `<!subteam^S06RHTF937F> Release *v${releaseVersion}* failed.`,
      attachments: [
        {
          title: `Release Failure`,
          color: '#ff0000',
          fallback: 'Release failed',
          text: `Please check the <https://github.com/bitmovin/bitmovin-player-ui/actions/runs/${runId}|failed run>`,
        },
      ],
    };
  }

  fetch(slackWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
    .then(async response => {
      if (!response.ok) {
        throw new Error(`Slack rejected the message: ${response.status} ${await response.text()}`);
      }
    })
    .catch(error => {
      console.error(error.message);
      process.exit(1);
    });
}
