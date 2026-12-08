export interface BookCountsTable {
  drive_id: string;
  books: number;
}

export interface DB {
  book_counts: BookCountsTable;
}
