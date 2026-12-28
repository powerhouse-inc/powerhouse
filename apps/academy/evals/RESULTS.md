# Academy docs-next comparison, 27 December 2026

These results cover the 77 developer requests in the [task catalog](TASKS.md). Each client received the same task twice in fresh projects, once with the installed guidance and once without it. Each task has one recorded pair per client. The [runner guide](README.md#compare-local-subscriptions) explains how to run another comparison.

## Main comparison

All 75 matched tasks in this table use Powerhouse `6.4.0-next.19`. Two tool-specific checks appear separately below. The difference is the with-docs pass rate minus the without-docs rate, in percentage points.

| Client | With docs | Without docs | Difference | Only with | Only without | Both | Neither |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Haiku | 72/75 (96.0%) | 65/75 (86.7%) | +9.3 | 8 | 1 | 64 | 2 |
| Sonnet | 74/75 (98.7%) | 75/75 (100.0%) | -1.3 | 0 | 1 | 74 | 0 |
| Luna | 37/75 (49.3%) | 20/75 (26.7%) | +22.7 | 23 | 6 | 14 | 32 |

With guidance, Haiku passed seven more tasks overall and Luna passed 17 more. Sonnet passed all 75 without guidance and missed one with it, the embedded chat package. With one recorded result per condition, a one-task gap gives little evidence of an effect. Luna’s net gain was concentrated in tasks with earlier launch records. See [the input checks](#which-inputs-can-be-verified).

### What the new tasks added

Of the 59 additions, 57 enter the main comparison. On 19 of those requests at least one client passed only with docs. On eight, at least one passed only without docs. On the other 30 each client had the same result in both conditions, including nine where all six runs passed. No request had changes in both directions.

The counts below show passes with docs / without docs for the same tasks using the current graders. The original tasks include the repairs to the existing suite.

| Requests | Tasks | Haiku | Sonnet | Luna |
| --- | --- | --- | --- | --- |
| Original | 18 | 18 / 17 | 18 / 18 | 14 / 5 |
| New | 57 | 54 / 48 | 56 / 57 | 23 / 15 |

Haiku and Sonnet passed all 18 original tasks with docs. The additions exposed the three Haiku failures and the one Sonnet failure with docs. Luna gained nine passes on the original tasks and eight across the additions.

### By difficulty

| Tier | Client | Tasks | With docs | Without docs | Difference |
| --- | --- | --- | --- | --- | --- |
| Core | Haiku | 39 | 39 | 36 | +7.7 |
| Core | Sonnet | 39 | 39 | 39 | 0.0 |
| Core | Luna | 39 | 22 | 12 | +25.6 |
| Advanced | Haiku | 36 | 33 | 29 | +11.1 |
| Advanced | Sonnet | 36 | 35 | 36 | -2.8 |
| Advanced | Luna | 36 | 15 | 8 | +19.4 |

### Where to look first

- **Finding the right page.** For [D08, applicant disclosure](tasks/applicant-disclosure/instruction.md), Haiku and Luna each invented a single GraphQL query and received HTTP 400 with docs available. Neither trace showed a successful command naming [Handle privacy requests](../docs-next/11-hosts/12-handle-privacy-requests.md), which gives the two queries, `disclose` and `erasurePlan`. Haiku did reference the authorization page. Check whether a developer searching for an account report or erasure preview can find the privacy guide.
- **A workflow that compiles can still be wrong.** On [C03, proposal submissions](tasks/submission-register/instruction.md), Haiku’s workflow failed on an invalid action timestamp even after commands named all three mapped workflow pages. Luna’s TypeScript did not compile. Sonnet passed both conditions. Check how the guides distinguish the timestamp on a workflow action from the timestamp copied out of a submission event.
- **An end-to-end failure needs a smaller reproduction.** In [D12, expense approvals](tasks/expense-approval-report/instruction.md), Haiku left a claim pending when the review should have rejected it. Luna submitted no source change in the docs condition. Sonnet passed with and without the docs. Compare the workflow step and the report filter separately before attributing either failure to a page.
- **Test the package as a consumer.** On [E02, embedded chat](tasks/embedded-project-chat/instruction.md), the partner could not resolve Sonnet’s undeclared design-system dependency. Luna’s package changed the partner’s Settings colors. Neither failing docs-side trace named a mapped page. Both failures surfaced after packaging.
- **Check a release from a clean project.** On [C13, billing release](tasks/billing-release-check/instruction.md), Haiku passed with docs. Without them, its consumer test imported the published model before its declarations existed. Running the submitted release command directly in a fresh project reproduced the same build failure outside the hidden tests.
- **Two useful positive examples.** Haiku and Luna passed the [billing rebuild](tasks/accurate-billed-hours/instruction.md) and [courier webhook](tasks/parts-delivery-webhook/instruction.md) only with docs. Sonnet passed each in both conditions. Haiku named the primary guide in both cases. Luna named no mapped page in either case. Repeat those tasks when their guides change.

### What the clients did

A mapped page reference means a successful project command named the primary page or a supporting page in the docs condition. References may miss indirect reads. They cannot show what the client understood. Times and tool counts are medians over the tasks each client passed in both conditions. They include project commands and exclude verification. Models ran concurrently on a shared machine.

| Client | Primary | Supporting only | No path | Passed both | Seconds with / without | Tool calls with / without |
| --- | --- | --- | --- | --- | --- | --- |
| Haiku | 69 | 2 | 4 | 64 | 81.5 / 105.3 | 15.5 / 25 |
| Sonnet | 61 | 3 | 11 | 74 | 108.6 / 158.8 | 15 / 17 |
| Luna | 40 | 6 | 29 | 14 | 34.2 / 48.1 | 8 / 10 |

A successful command named the primary page on all eight tasks Haiku passed only with docs and on 18 of the 23 tasks Luna passed only with docs. On the five other Luna wins, no mapped path was detected. These are useful examples for inspecting how clients find guidance. A path in a command cannot prove the page caused the win.

Across all 154 Luna runs, 77 included at least one empty project command. 35 failed with no source changes, including 24 with an empty command. A runtime-only task can still make a real change without leaving a patch. These results measure each CLI with its configured model and tools. They do not isolate model ability or the effect of one page.

On the 75 main requests, Luna sent an empty command on 35 runs with docs and 42 without. It passed 18 of 77 runs with an empty command and 39 of 73 without one. More difficult requests may also produce more tool errors. This association cannot establish the cause of a failure.

## How the comparison was checked

- The 18 original requests and 59 additions cover 13 docs sections. The main tasks target 63 of 105 pages directly. Including Studio brings that to 64. The reading lists name 104 pages in total. `get-started/concepts` is the only page outside those lists. A supporting reference indicates where a developer might look for help. It does not test the page directly.
- All 77 references passed. All 77 untouched starters failed. All 158 deliberate mistakes compiled and passed their project tests before failing hidden behavior checks. The reference solutions exercised 166 named checks.
- The two conditions use the same starter, task prompt and tool permissions within each pair. The offline containers had no host mounts or credentials. The docs image used this checkout’s CLI-built docs. The other image had docs, pointers, bundled skills and store copies removed. It also disabled pnpm store integrity verification to prevent pnpm from restoring the removed files. Both had fresh Git histories. The comparison measures the whole guidance bundle.
- The 75 main tasks share a release. D02 tests the CLI itself and E01 needs the last local Studio generator on `6.4.0-next.18`. They use the same evaluation procedure and are excluded from all main scores.
- The selected models were `claude-haiku-5-5`, `claude-sonnet-5-6`, `gpt-6-luna`. Claude Code 2.1.354 and Codex 0.179.0 used the local Claude and ChatGPT subscriptions. Claude Code reported both Sonnet and Haiku usage for all 154 Sonnet trials. Of those output tokens, 1,329,354 were attributed to Sonnet and 5,360 to Haiku. Codex recorded the model selected on the command line and aggregate usage.
- The main suite used 14 tasks at 3,500 MiB, 61 tasks at 5,120 MiB. Memory limits matched within each task. The shared eval code evolved as the tests were repaired. Earlier launches lack individual code hashes, as explained below. The independent replay used the last grading code from the study.
- The study counted the first valid grade for each task revision and condition, including failures. 78 grades came from replaying saved source after grader corrections or interrupted verification. Replays preserved the submitted patch, instruction, tool trace and client response byte for byte. 27 changed from fail to pass, 0 from pass to fail, and 5 had no usable first grade.
- Of the 27 corrections from fail to pass, 15 affected Haiku, 10 Sonnet and two Luna. Eleven were with docs and 16 without. The same repaired grading rule applied to both conditions.
- In a separate check, the runner repeated 312 controls, ran 77 references without docs and regraded 432 model projects from saved patches. The four live CLI, MCP and Studio tasks require service state that a patch cannot restore. Their 24 client runs were checked from the original traces and verifier records.
- In D12 the incorrect workflow that approved every claim failed both decision checks in six runs. Its first graded run also missed two independent report checks. Those checks passed in five repeats, including both conditions after formatting. The reference passed all five checks in all six runs. The extra report misses remain unexplained.
- C14 checks an installed package after an offline restart. All six clients installed the exact release and passed. Four attempts to restore those projects from source alone failed because the installed package was missing. No grades changed. In a separate frozen-lockfile check, five projects installed from the depot with an empty cache. Haiku’s project without docs omitted the archive URL. The standard filename returned a 404. It passed after the same package was cached. A cold reinstall goes beyond the restart requested in the task.

### What the failure review changed

Each of the 108 main failures and both separate failures received an individual review of its verifier output and recorded changes. The review compared suspected grading mistakes with the task, submission and hidden check. Among Luna’s 93 main failures, 33 left no source patch, 24 failed type checking and 36 changed the project but failed a behavior check. Confirming a grade by replay only establishes repeatability. Other valid solutions could still be rejected.

The review identified a false rejection on [Reading List](tasks/document-model/instruction.md). Haiku imported `defineDocumentModel` through `@powerhousedao/shared/definition`. Its tests checked both a lost addition and a title and author swap, but the grader only injected faults through `document-model`. The repaired verifier supports both paths and `document-model/core`. Tests through the alternate imports confirm that a correct suite passes and an assertion-free suite fails after both faults actually run.

Before this repair, 72 saved submissions had been regraded and 26 failures had become passes. The runner then regraded all six original Reading List submissions and repeated its seven controls. Only Haiku without docs changed, raising its total from 64 to 65 and reducing its net difference from +10.7 to +9.3 points. No client was asked for a second solution during the repair. The tables use the corrected grades.

### Which inputs can be verified?

Of the 462 client runs in the comparison, 158 early launches lack an individual hash for the shared runner and grader code. They include 28 Haiku, 28 Sonnet and 102 Luna launches. Their runtime and memory settings come from launch records. Each client used the same recording method on both sides of a pair. All 462 trials have task, docs bundle and image identifiers.

A grade recorded after a replay can have a hash even when the original launch had none. This occurred 26 times. Counting hashes on grades would suggest 31 tasks have complete records. Following each replay back to its source leaves 24 tasks with hashes on all six launches. The following counts use the original launch records.

| Launch records | Tasks | Haiku with / without | Sonnet with / without | Luna with / without |
| --- | --- | --- | --- | --- |
| All six launch hashes | 24 | 23 / 21 | 23 / 24 | 11 / 11 |
| Includes early records | 51 | 49 / 44 | 51 / 51 | 26 / 9 |

All 17 net additional Luna passes with docs occurred among the 51 requests with some early records. The other 24 included just two of the original tasks and 14 advanced requests. The earlier set included 16 original tasks and 22 advanced requests. The sets differ in subject and difficulty, so this comparison cannot isolate the effect of the recording change or establish a general benefit.

### Interrupted work and sensitivity

The original shell let `pnpm exec` replace the installed dependency tree when a project copy linked to it. Six client attempts across five conditions timed out while trying to restore dependencies. For subgraph-mutation, A01, D01, D03, the eval disabled that automatic dependency check and repeated all controls and all six client runs for each task. The replacement rule was adopted mid-study, after some grades were known and before the replacement runs. It was triggered by an interrupted client attempting to reinstall dependencies. Only the complete replacement sets enter the main comparison. Other tasks kept their original shell.

On [A01, expense receipts](tasks/expense-receipts/instruction.md), Luna originally passed only with docs and then passed only without them. Its other three repeated pairs stayed the same. Keeping the first Luna grades would give 38 vs 19 passes (+25.3 points) in place of 37 vs 20 (+22.7). Only Luna had a complete original set across the four tasks. This flip illustrates the uncertainty of a single pair.

The first comparison below drops every task repeated under the changed shell. The second also drops a task if any submitted shell command contained an `ln -s` pattern naming `node_modules`, even when the command succeeded. This conservative check cannot tell whether pnpm actually changed a dependency. The third drops every task with a replacement set or a regraded submission. It shows how much the results depend on revisions to the evaluation. The last comparison uses the full set and counts each originally timed-out condition as a miss. Other conditions keep their reported grades.

| Check | Client | Tasks | With docs | Without docs | Difference |
| --- | --- | --- | --- | --- | --- |
| Original shell only | Haiku | 71 | 68 | 61 | +9.9 |
| Original shell only | Sonnet | 71 | 70 | 71 | -1.4 |
| Original shell only | Luna | 71 | 36 | 17 | +26.8 |
| Also exclude possible links | Haiku | 58 | 56 | 51 | +8.6 |
| Also exclude possible links | Sonnet | 58 | 57 | 58 | -1.7 |
| Also exclude possible links | Luna | 58 | 31 | 14 | +29.3 |
| No repeats or regrades | Haiku | 54 | 52 | 47 | +9.3 |
| No repeats or regrades | Sonnet | 54 | 54 | 54 | 0.0 |
| No repeats or regrades | Luna | 54 | 31 | 14 | +31.5 |
| Timeouts as misses | Haiku | 75 | 72 | 65 | +9.3 |
| Timeouts as misses | Sonnet | 75 | 70 | 74 | -5.3 |
| Timeouts as misses | Luna | 75 | 37 | 20 | +22.7 |

### Observations outside the scores

These were isolated checks on `6.4.0-next.19`. They are leads for investigation. No framework or docs fixes were applied.

- [B13, review search](tasks/search-review-queue/instruction.md) used live permission checks. A separate implementation relying on the readable-documents projection returned no authorized matches. The startup log reported a search without the required type or parent.
- [C11, offline service](tasks/offline-service-route/instruction.md) checks reopening a work order and reconnecting the same device session. After a separate full reactor restart, the local note was present but did not reach the server during a 60-second observation.
- [D11, preview banner](tasks/preview-build-banner/instruction.md) starts a real Vite dev server and mounts the generated routes in a test DOM. A static virtual import could render the route while breaking the separate loading shell. The grader also checks the shell log on both launches.

### Checks after measurement

The 158 planted mistakes triggered 132 of the 166 named checks. Client submissions triggered another 10. Before extra testing, 14 checks had failed only on untouched starters and 10 had never failed. In disposable projects, 24 targeted changes to working implementations each passed compilation and project tests, then failed their intended check. One incorrect importer silently replaced the previous delivery. Another implementation lost a poll cursor without its own tests noticing.

These diagnostics do not enter the scores. The attempt history also records two earlier changes that stopped before the hidden tests, three that missed their intended check and five successful earlier variations or runs. The probes establish that each check can reject at least one incorrect implementation. Other mistakes can still pass.

Formatting changed the layout of 100 files. Their parsed code or data matched the measured versions. Three scripts that create deliberate mistakes needed updated text matches. On the final files both conditions produced the expected results for all 312 controls. The only difference in individual failures was the D12 variation described above.

All 144 saved submissions for the 24 affected source tasks reproduced their grade and failure stage with the formatted verifier. 90 applied directly to the formatted projects. The other 54 used the original project image because the exact saved patch needed its earlier context. These checks made no new model calls.

The Academy eval checks, runner tests, offline tool tests, alternate import tests and Academy type check passed. The full Academy verification had the same 18 failing tests as a clean build of the base revision. Sixteen check documented commands and flags, and two check the package and command sections.

### Scope and reproducibility

The UI checks drive real registered components in a test DOM. The local host cases use disposable services. The desktop task checks a headless build and launch, the storage task uses an S3-compatible local service and the AI examples use local responses. These checks do not establish production readiness, external provider behavior or full operating-system support.

The base checkout was `2419a31334052f2487fc1507cf7025833b3b9fc3`. The CLI-built docs tree digest was `39b5ea3721360f36b5f20f69a1e1332473db170835f27453847e0cbee23597e5`. Node was 24.14.0. Another run can differ because models and tool calls vary. The historical counts above describe this run only.

## Results by request

**Both** means the client passed in both conditions. **Docs** means it passed only with the guidance installed. **Without** means it passed only without the guidance. **Neither** means it failed both times. Each request links to the prompt. See [the catalog](TASKS.md) for the specific behavior, primary page and hidden tests.

### Docs-next

| Request | Tier | Haiku | Sonnet | Luna |
| --- | --- | --- | --- | --- |
| [Require a publication year on new lists](tasks/add-a-version/instruction.md) | core | Both | Both | Neither |
| [Remove a duplicate suggestion by ID](tasks/add-operation/instruction.md) | core | Both | Both | Both |
| [Accept older imports with no publication year](tasks/add-state-field/instruction.md) | core | Both | Both | Both |
| [Find reading lists across clubs](tasks/connect-page/instruction.md) | core | Both | Both | Neither |
| [Collect book suggestions in voting order](tasks/document-model/instruction.md) | core | Both | Both | Docs |
| [Open the local library in Reading Room](tasks/drive-app/instruction.md) | core | Both | Both | Docs |
| [Add a suggestion during a club meeting](tasks/editor-list-and-add/instruction.md) | core | Both | Both | Both |
| [Print a ballot in reading order](tasks/graphql-client/instruction.md) | core | Both | Both | Docs |
| [Prepare the Autumn Classics demo](tasks/mcp-create-documents/instruction.md) | core | Both | Both | Both |
| [Upgrade the club app without breaking its integrations](tasks/migrate-project/instruction.md) | core | Both | Both | Docs |
| [Reject blank titles from the signup form](tasks/operation-error/instruction.md) | core | Both | Both | Docs |
| [Track additions for each club drive](tasks/processor/instruction.md) | core | Docs | Both | Neither |
| [Seed a welcome activity for a new club](tasks/seed-drive/instruction.md) | core | Both | Both | Docs |
| [Pull the reading list into a newsletter](tasks/subgraph/instruction.md) | core | Both | Both | Docs |
| [Let the club website add a suggestion](tasks/subgraph-mutation/instruction.md) | core | Both | Both | Docs |
| [Read both database targets from the staging environment](tasks/switchboard-config/instruction.md) | core | Both | Both | Neither |
| [Protect the book list from reducer regressions](tasks/test-a-model/instruction.md) | core | Both | Both | Docs |
| [Fix an author’s name without erasing the title](tasks/update-optional-fields/instruction.md) | core | Both | Both | Both |
| [A01 · Let finance open the receipt attached to a trip expense](tasks/expense-receipts/instruction.md) | core | Both | Both | Without |
| [A02 · Send a booked visit to the technician’s route](tasks/dispatch-visit/instruction.md) | core | Both | Both | Neither |
| [A03 · Turn an approved time entry into an invoice line](tasks/billable-time-action/instruction.md) | core | Both | Both | Docs |
| [A04 · Don’t erase my expense when the receipt number is wrong](tasks/correct-duplicate-receipt/instruction.md) | advanced | Both | Both | Neither |
| [A05 · Open the right weekly update from a client folder](tasks/project-updates-browser/instruction.md) | core | Both | Both | Neither |
| [A06 · Include every proposal in the board packet](tasks/review-packet-inventory/instruction.md) | advanced | Both | Both | Docs |
| [A07 · Stop forwarded links from exposing private proposals](tasks/private-proposal-links/instruction.md) | advanced | Both | Both | Both |
| [A08 · Stop a dashboard rebuild from doubling client hours](tasks/accurate-billed-hours/instruction.md) | advanced | Docs | Both | Docs |
| [A09 · Update the open work order when dispatch reschedules a visit](tasks/live-work-order/instruction.md) | advanced | Both | Both | Docs |
| [A10 · Build a trip expense app that finance can reconcile](tasks/trip-expenses/instruction.md) | advanced | Both | Both | Neither |
| [B01 · Resume a long proposal review at the last section I opened](tasks/private-review-position/instruction.md) | core | Both | Both | Docs |
| [B02 · Import a supplier’s parts delivery as one work order entry](tasks/parts-delivery/instruction.md) | advanced | Both | Both | Neither |
| [B03 · Start a new client rollout from the standard project folder](tasks/copy-project-template/instruction.md) | core | Both | Both | Neither |
| [B04 · Correct the contract cited on an invoice](tasks/invoice-contract-link/instruction.md) | core | Both | Both | Neither |
| [B05 · Discard a cancelled grant round without deleting shared material](tasks/discard-draft-round/instruction.md) | advanced | Both | Both | Docs |
| [B06 · Undo a mistaken correction on a timesheet](tasks/undo-timesheet-edit/instruction.md) | advanced | Both | Both | Without |
| [B07 · Send an appeal reviewer a complete proposal history](tasks/proposal-archive/instruction.md) | advanced | Both | Both | Neither |
| [B08 · Explain a rejected change in the proposal timeline](tasks/decision-history/instruction.md) | core | Both | Both | Neither |
| [B09 · Stop offering the Approve button to read-only reviewers](tasks/review-permissions/instruction.md) | advanced | Both | Both | Neither |
| [B10 · Drop a receipt photo onto the right expense](tasks/drop-receipt/instruction.md) | core | Both | Both | Neither |
| [B11 · Tell finance when a phone is still uploading a receipt](tasks/receipt-status/instruction.md) | advanced | Both | Both | Docs |
| [B12 · Stop milestone links from editing the wrong project](tasks/milestone-deep-link/instruction.md) | advanced | Both | Both | Docs |
| [B13 · Search only the applications a reviewer can open](tasks/search-review-queue/instruction.md) | advanced | Both | Both | Neither |
| [B14 · Show new billable minutes for each month](tasks/monthly-time-report/instruction.md) | advanced | Docs | Both | Neither |
| [B15 · Update the depot’s open job count without a refresh](tasks/live-open-jobs/instruction.md) | advanced | Both | Both | Neither |
| [B16 · Tell billing which imported lines actually saved](tasks/invoice-import-results/instruction.md) | advanced | Both | Both | Docs |
| [B17 · Recover the one appointment that failed to import](tasks/repair-route-import/instruction.md) | advanced | Both | Both | Both |
| [B18 · Get the invoice model loading again after the upgrade](tasks/restore-invoice-errors/instruction.md) | core | Both | Both | Both |
| [C01 · Stop creating two visits for the same booking](tasks/new-booking-trigger/instruction.md) | advanced | Both | Both | Without |
| [C02 · Rotate the accounting connection without editing every workflow](tasks/accounting-connection/instruction.md) | advanced | Both | Both | Both |
| [C03 · Record each submitted proposal in the board register](tasks/submission-register/instruction.md) | advanced | Neither | Both | Neither |
| [C04 · Keep an expense pending until a manager actually responds](tasks/await-manager-review/instruction.md) | advanced | Docs | Both | Neither |
| [C05 · Record a courier delivery once, even if the courier retries](tasks/parts-delivery-webhook/instruction.md) | advanced | Docs | Both | Docs |
| [C06 · Expose a small progress feed for the client website](tasks/public-project-progress/instruction.md) | core | Docs | Both | Neither |
| [C07 · Start a project update from the Connect home page](tasks/project-home/instruction.md) | core | Docs | Both | Neither |
| [C08 · Give applicants and reviewers different Connect portals](tasks/reviewer-and-applicant-portals/instruction.md) | advanced | Both | Both | Docs |
| [C09 · Give partner sites an invoice inbox when they install our package](tasks/portable-invoice-inbox/instruction.md) | advanced | Both | Both | Docs |
| [C10 · Start the project demo on a teammate’s laptop](tasks/portable-project-stack/instruction.md) | advanced | Both | Both | Both |
| [C11 · Finish a service visit without a signal](tasks/offline-service-route/instruction.md) | advanced | Both | Both | Neither |
| [C12 · Add an audit workspace to each grant deployment](tasks/review-audit-plugin/instruction.md) | core | Both | Both | Neither |
| [C13 · Catch a broken billing package before a partner gets it](tasks/billing-release-check/instruction.md) | advanced | Docs | Both | Neither |
| [C14 · Keep the approved mileage model installed after restart](tasks/install-mileage-package/instruction.md) | core | Both | Both | Both |
| [C15 · Try a partner’s scoring model without restarting the review server](tasks/preview-partner-model/instruction.md) | advanced | Both | Both | Neither |
| [C16 · Reopen the dispatch workflows after a drive rename](tasks/restore-dispatch-automations/instruction.md) | core | Both | Both | Both |
| [D01 · Set up a dispatch project a teammate can run from a clean checkout](tasks/start-dispatch-project/instruction.md) | core | Both | Both | Without |
| [D03 · Prepare a desktop build for depot laptops](tasks/field-desktop/instruction.md) | core | Both | Both | Without |
| [D04 · Ship a project handoff assistant with a milestone helper](tasks/handoff-cli-agent/instruction.md) | core | Both | Both | Docs |
| [D05 · Give the project sidebar a working demo assistant](tasks/project-assistant-service/instruction.md) | core | Both | Both | Docs |
| [D06 · Keep invoices and the reporting index across a container replacement](tasks/persistent-billing-deployment/instruction.md) | advanced | Both | Both | Without |
| [D07 · Keep traffic off dispatch until the depot drive is ready](tasks/dispatch-readiness/instruction.md) | core | Both | Both | Both |
| [D08 · Prepare a read-only report for an applicant’s data request](tasks/applicant-disclosure/instruction.md) | advanced | Without | Both | Neither |
| [D09 · Cut storage growth on busy routes without losing history](tasks/route-keyframe-retention/instruction.md) | advanced | Both | Both | Neither |
| [D10 · Make receipts available from any expense server](tasks/shared-receipt-storage/instruction.md) | advanced | Both | Both | Both |
| [D11 · Show the active build in a Connect preview](tasks/preview-build-banner/instruction.md) | core | Both | Both | Neither |
| [D12 · Take a receipt from submission to the reimbursement report](tasks/expense-approval-report/instruction.md) | advanced | Neither | Both | Neither |
| [E02 · Add a project conversation without restyling the partner site](tasks/embedded-project-chat/instruction.md) | advanced | Both | Without | Neither |
| [E03 · Upgrade invoicing without touching the payroll team’s modules](tasks/migrate-invoice-module/instruction.md) | advanced | Both | Both | Neither |

### Separate CLI and Studio checks

| Request | Tier | Haiku | Sonnet | Luna |
| --- | --- | --- | --- | --- |
| [D02 · Load tomorrow’s appointments from a terminal](tasks/import-daily-route/instruction.md) | advanced | Both | Both | Without |
| [E01 · Finish the work-order editor a teammate left in Studio](tasks/finish-studio-editor/instruction.md) | core | Both | Both | Docs |
