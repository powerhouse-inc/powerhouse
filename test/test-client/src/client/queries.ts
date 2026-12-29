export const FIND_DRIVES_QUERY = `
  query FindDrives($type: String!) {
    findDocuments(search: { type: $type }) {
      items {
        id
        name
        documentType
      }
    }
  }
`;

export const FIND_GROUPS_QUERY = `
  query FindGroups($type: String!) {
    findDocuments(search: { type: $type, parentId: "powerhouse" }) {
      items {
        id
        name
        documentType
      }
    }
  }
`;
