import {
  defineDocumentModel,
  materialize,
  ph,
  type MaterializedDocumentModelModule,
} from "../definition/index.js";
import type { DocumentDrivePHState } from "./types.js";
import { driveReducer } from "./src/reducers/drive.js";
import { nodeReducer } from "./src/reducers/node.js";

const FolderNode = ph.object("FolderNode", {
  fields: {
    id: ph.String({ required: true }),
    name: ph.String({ required: true }),
    kind: ph.String({ required: true }),
    parentFolder: ph.String(),
  },
});

const FileNode = ph.object("FileNode", {
  fields: {
    id: ph.String({ required: true }),
    name: ph.String({ required: true }),
    kind: ph.String({ required: true }),
    documentType: ph.String({ required: true }),
    parentFolder: ph.String(),
  },
});

const Node = ph.union("Node", { members: [FolderNode, FileNode] });

const DocumentDriveState = ph.object("DocumentDriveState", {
  fields: {
    name: ph.String({ required: true }),
    nodes: ph.list(ph.ref(Node, { required: true }), {
      required: true,
    }),
    icon: ph.String(),
  },
});

const ListenerFilter = ph.object("ListenerFilter", {
  fields: {
    documentType: ph.list(ph.String({ required: true }), { required: true }),
    documentId: ph.list(ph.ID({ required: true })),
    scope: ph.list(ph.String({ required: true })),
    branch: ph.list(ph.String({ required: true })),
  },
});

const TransmitterType = ph.enum("TransmitterType", {
  values: [
    "Internal",
    "SwitchboardPush",
    "PullResponder",
    "SecureConnect",
    "MatrixConnect",
    "RESTWebhook",
  ],
});

const ListenerCallInfo = ph.object("ListenerCallInfo", {
  fields: {
    transmitterType: ph.ref(TransmitterType),
    name: ph.String(),
    data: ph.String(),
  },
});

const Listener = ph.object("Listener", {
  fields: {
    listenerId: ph.ID({ required: true }),
    label: ph.String(),
    block: ph.Boolean({ required: true }),
    system: ph.Boolean({ required: true }),
    filter: ph.ref(ListenerFilter, { required: true }),
    callInfo: ph.ref(ListenerCallInfo),
  },
});

const TriggerType = ph.enum("TriggerType", { values: ["PullResponder"] });

const PullResponderTriggerData = ph.object("PullResponderTriggerData", {
  fields: {
    listenerId: ph.ID({ required: true }),
    url: ph.String({ required: true }),
    interval: ph.String({ required: true }),
  },
});

const TriggerData = ph.union("TriggerData", {
  members: [PullResponderTriggerData],
});

const Trigger = ph.object("Trigger", {
  fields: {
    id: ph.ID({ required: true }),
    type: ph.ref(TriggerType, { required: true }),
    data: ph.ref(TriggerData),
  },
});

const DocumentDriveLocalState = ph.object("DocumentDriveLocalState", {
  fields: {
    sharingType: ph.String(),
    listeners: ph.list(ph.ref(Listener, { required: true }), {
      required: true,
    }),
    triggers: ph.list(ph.ref(Trigger, { required: true }), { required: true }),
    availableOffline: ph.Boolean({ required: true }),
  },
});

const ListenerFilterInput = ph.input("ListenerFilterInput", {
  fields: {
    documentType: ph.list(ph.String({ required: true })),
    documentId: ph.list(ph.ID({ required: true })),
    scope: ph.list(ph.String({ required: true })),
    branch: ph.list(ph.String({ required: true })),
  },
});

const ListenerCallInfoInput = ph.input("ListenerCallInfoInput", {
  fields: {
    transmitterType: ph.ref(TransmitterType),
    name: ph.String(),
    data: ph.String(),
  },
});

const ListenerInput = ph.input("ListenerInput", {
  fields: {
    listenerId: ph.ID({ required: true }),
    label: ph.String(),
    block: ph.Boolean({ required: true }),
    system: ph.Boolean({ required: true }),
    filter: ph.ref(ListenerFilterInput, { required: true }),
    callInfo: ph.ref(ListenerCallInfoInput),
  },
});

const PullResponderTriggerDataInput = ph.input(
  "PullResponderTriggerDataInput",
  {
    fields: {
      listenerId: ph.ID({ required: true }),
      url: ph.String({ required: true }),
      interval: ph.String({ required: true }),
    },
  },
);

const TriggerInput = ph.input("TriggerInput", {
  fields: {
    id: ph.ID({ required: true }),
    type: ph.ref(TriggerType, { required: true }),
    data: ph.ref(PullResponderTriggerDataInput),
  },
});

const context = defineDocumentModel({
  id: "powerhouse/document-drive",
  name: "DocumentDrive",
  description: "",
  extension: "phdd",
  version: 1,
  author: { name: "Powerhouse Inc", website: "https://www.powerhouse.inc/" },
  scopes: {
    global: {
      schema: DocumentDriveState,
      initialValue: { name: "", nodes: [], icon: null },
    },
    local: {
      schema: DocumentDriveLocalState,
      initialValue: {
        listeners: [],
        triggers: [],
        sharingType: "private",
        availableOffline: false,
      },
    },
  },
});

const node = context.module("Node", {
  description: "",
  operations: ({ global }) => ({
    addFile: global({
      input: {
        id: ph.ID({ required: true }),
        name: ph.String({ required: true }),
        documentType: ph.String({ required: true }),
        parentFolder: ph.ID(),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.addFileOperation(state, action, dispatch);
      },
    }),
    addFolder: global({
      input: {
        id: ph.ID({ required: true }),
        name: ph.String({ required: true }),
        parentFolder: ph.ID(),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.addFolderOperation(state, action, dispatch);
      },
    }),
    deleteNode: global({
      input: {
        id: ph.ID({ required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.deleteNodeOperation(state, action, dispatch);
      },
    }),
    updateFile: global({
      input: {
        id: ph.ID({ required: true }),
        parentFolder: ph.ID(),
        name: ph.String(),
        documentType: ph.String(),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.updateFileOperation(state, action, dispatch);
      },
    }),
    updateNode: global({
      input: {
        id: ph.ID({ required: true }),
        parentFolder: ph.ID(),
        name: ph.String(),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.updateNodeOperation(state, action, dispatch);
      },
    }),
    copyNode: global({
      input: {
        srcId: ph.ID({ required: true }),
        targetId: ph.ID({ required: true }),
        targetName: ph.String(),
        targetParentFolder: ph.ID(),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.copyNodeOperation(state, action, dispatch);
      },
    }),
    moveNode: global({
      input: {
        srcFolder: ph.ID({ required: true }),
        targetParentFolder: ph.ID(),
      },
      reduce(state, _input, { action, dispatch }) {
        nodeReducer.moveNodeOperation(state, action, dispatch);
      },
    }),
  }),
});

const drive = context.module("Drive", {
  description: "",
  operations: ({ global, local }) => ({
    setDriveName: global({
      input: {
        name: ph.String({ required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.setDriveNameOperation(state, action, dispatch);
      },
    }),
    setDriveIcon: global({
      input: {
        icon: ph.String(),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.setDriveIconOperation(state, action, dispatch);
      },
    }),
    setSharingType: local({
      input: {
        type: ph.String({ required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.setSharingTypeOperation(state, action, dispatch);
      },
    }),
    setAvailableOffline: local({
      input: {
        availableOffline: ph.Boolean({ required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.setAvailableOfflineOperation(state, action, dispatch);
      },
    }),
    addListener: local({
      input: {
        listener: ph.ref(ListenerInput, { required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.addListenerOperation(state, action, dispatch);
      },
    }),
    removeListener: local({
      input: {
        listenerId: ph.String({ required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.removeListenerOperation(state, action, dispatch);
      },
    }),
    addTrigger: local({
      input: {
        trigger: ph.ref(TriggerInput, { required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.addTriggerOperation(state, action, dispatch);
      },
    }),
    removeTrigger: local({
      input: {
        triggerId: ph.String({ required: true }),
      },
      reduce(state, _input, { action, dispatch }) {
        driveReducer.removeTriggerOperation(state, action, dispatch);
      },
    }),
  }),
});

const module = materialize(context.version({ modules: [node, drive] }));

/**
 * The cast bridges one published type: `ListenerFilter.documentType` may be
 * `null` there, as the reducer stores it, but the model serves `[String!]!`.
 */
export const DocumentDrive = module as MaterializedDocumentModelModule<
  DocumentDrivePHState,
  typeof module.actions
>;
