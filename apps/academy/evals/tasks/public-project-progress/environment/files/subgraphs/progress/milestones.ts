export type Milestone = {
  projectId: string;
  name: string;
  notes: string;
  published: boolean;
  completed: boolean;
};

export const milestones: Milestone[] = [
  {
    projectId: "elm",
    name: "Design",
    notes: "Partner quote",
    published: true,
    completed: true,
  },
  {
    projectId: "elm",
    name: "Build",
    notes: "Internal estimate",
    published: true,
    completed: false,
  },
  {
    projectId: "elm",
    name: "Budget",
    notes: "Awaiting review",
    published: false,
    completed: true,
  },
  {
    projectId: "oak",
    name: "Pilot",
    notes: "Client call",
    published: true,
    completed: true,
  },
  {
    projectId: "oak",
    name: "Rollout",
    notes: "Draft plan",
    published: false,
    completed: false,
  },
];
