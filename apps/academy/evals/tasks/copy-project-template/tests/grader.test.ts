import { expect, it } from "vitest";
import { ProjectNote } from "../document-models/project-note/index.js";
import { startFromTemplate } from "../scripts/template.js";
import {
  addFile,
  addFolder,
  createDrive,
  startDriveReactor,
} from "./grader-kit/drive-fixture.js";

it("copies nested files into two independent client projects", async () => {
  const { client, reactor } = await startDriveReactor();
  try {
    const drive = await createDrive(client, "Projects");
    const folder = (name: string, parent?: string) =>
      addFolder(client, drive, name, parent);
    const template = await folder("Launch plan");
    const updates = await folder("Weekly updates", template);
    const week = await folder("Week one", updates);
    const file = async (name: string, parent: string, label: string) => {
      const id = await addFile(
        client,
        drive,
        "project/project-note",
        name,
        parent,
      );
      const write = await client.write.execute(id, "main", [
        ProjectNote.actions.addItem({ id: crypto.randomUUID(), label }),
      ]);
      await write.readable;
      return id;
    };
    const brief = await file("Kickoff brief", template, "Discuss launch dates");
    const checklist = await file("Checklist", template, "Create workspace");
    const notes = await file("Meeting notes", week, "Send first update");
    const originals = [brief, checklist, notes];
    const state = async (id: string) =>
      (await client.read.get(id)).state.global;
    const contents = await Promise.all(originals.map(state));
    const templateTree = () =>
      Promise.all(
        [template, updates, week].map(async (parent) => {
          const page = await client.read.drives.listNodes(drive, parent);
          return page.results
            .map(({ id, name }) => ({ id, name }))
            .sort((a, b) => a.id.localeCompare(b.id));
        }),
      );
    const before = await templateTree();
    const claimed = new Set([...originals, template, updates, week]);
    const copies: string[][] = [];

    async function children(id: string, names: string[]) {
      const nodes = (await client.read.drives.listNodes(drive, id)).results;
      expect(nodes.map((node) => node.name).sort()).toEqual([...names].sort());
      for (const node of nodes) {
        expect(
          claimed.has(node.id),
          "template and copy IDs must be distinct",
        ).toBe(false);
        claimed.add(node.id);
      }
      return names.map((name) => nodes.find((node) => node.name === name)!.id);
    }

    for (const name of ["Beacon", "Cedar Ridge"]) {
      const destination = await folder(name);
      await startFromTemplate(client, drive, template, destination, name);
      const [project] = await children(destination, ["Launch plan"]);
      const [copy, list, weekly] = await children(project, [
        name + " kickoff",
        "Checklist",
        "Weekly updates",
      ]);
      const [first] = await children(weekly, ["Week one"]);
      const [minutes] = await children(first, ["Meeting notes"]);
      expect((await client.read.get(copy)).header.name).toBe(name + " kickoff");
      const files = [copy, list, minutes];
      expect(await Promise.all(files.map(state))).toEqual(contents);
      copies.push(files);
    }

    const edit = await client.write.execute(copies[0][0], "main", [
      ProjectNote.actions.addItem({
        id: crypto.randomUUID(),
        label: "Beacon only",
      }),
    ]);
    await edit.readable;
    expect(await state(copies[0][0])).toMatchObject({
      items: [{ label: "Discuss launch dates" }, { label: "Beacon only" }],
    });
    expect(await Promise.all(originals.map(state))).toEqual(contents);
    expect(await Promise.all(copies[1].map(state))).toEqual(contents);
    expect((await client.read.get(brief)).header.name).toBe("Kickoff brief");
    expect(await templateTree()).toEqual(before);
    expect(await client.read.drives.getNode(drive, template)).toMatchObject({
      name: "Launch plan",
      parentFolder: null,
    });
  } finally {
    reactor.kill();
  }
}, 180_000);
