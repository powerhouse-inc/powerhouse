import { ReactorGroupV1 } from "@powerhousedao/reactor-group";
import type { Action } from "@powerhousedao/shared/document-model";
import type { TestDocument } from "../types.js";

const { setGroupName, setGroupDescription, addMember, removeMember } =
  ReactorGroupV1.actions;

const MAX_GROUP_MEMBERS = 1000;

function renameGroup() {
  return setGroupName({ name: `TestGroup_${crypto.randomUUID()}` });
}

export function generateGroupOperation(doc: TestDocument): Action {
  const draw = Math.random();
  if (draw < 0.3) return renameGroup();
  if (draw < 0.6) {
    return setGroupDescription({
      description: `Test description generated at ${new Date().toISOString()}`,
    });
  }

  const addresses = doc.memberAddresses;
  if (draw < 0.85 && addresses.length < MAX_GROUP_MEMBERS) {
    const address = `load-test-${crypto.randomUUID()}`;
    addresses.push(address);
    return addMember({ address });
  }
  if (addresses.length === 0) return renameGroup();

  const index = Math.floor(Math.random() * addresses.length);
  const [address] = addresses.splice(index, 1);
  return removeMember({ address });
}
