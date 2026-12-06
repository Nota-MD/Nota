
//!

//! |---|---|---|---|




//!

//!






//!









//!


//!

//!





//!

//!









//!



//!







//!

//!


//!

//!


//!

//!











import { $prose } from "@milkdown/kit/utils";
import type { Node as PMNode, NodeType, Schema } from "@milkdown/kit/prose/model";
import type { EditorState } from "@milkdown/kit/prose/state";
import type { Transaction } from "@milkdown/kit/prose/state";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import { goToNextCell, isInTable, selectedRect, tableNodeTypes } from "@milkdown/kit/prose/tables";

export const tableTabPluginKey = new PluginKey("nota-table-tab");





export function tableRowInsertionPosition(
  tableContentStart: number,
  precedingRowSizes: readonly number[],
): number {
  let position = tableContentStart;
  for (const size of precedingRowSizes) position += size;
  return position;
}









export function firstCellPosition(
  tableContentStart: number,
  precedingRowSizes: readonly number[],
): number {
  return tableRowInsertionPosition(tableContentStart, precedingRowSizes) + 2;
}












export function rowAndCellTypes(
  schema: Schema,
): { row: NodeType; cell: NodeType } {
  const tableTypes = tableNodeTypes(schema);
  return {
    row: schema.nodes.table_row ?? tableTypes.row,
    cell: schema.nodes.table_cell ?? tableTypes.cell,
  };
}



















export function handleTableTab(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  reverse: boolean,
): boolean {
  if (!isInTable(state)) return false;
  if (goToNextCell(reverse ? -1 : 1)(state, dispatch)) return true;

  if (reverse) return true;
  if (!dispatch) return true;
  const selectedTable = selectedRect(state);
  const precedingRowSizes: number[] = [];
  for (let i = 0; i < selectedTable.bottom; i++) {
    precedingRowSizes.push(selectedTable.table.child(i).nodeSize);
  }
  const { row: rowType, cell: cellType } = rowAndCellTypes(state.schema);
  const cells: PMNode[] = [];
  for (let i = 0; i < selectedTable.map.width; i++) {
    const cell = cellType.createAndFill();



    if (!cell) return true;
    cells.push(cell);
  }
  const tr = state.tr.insert(
    tableRowInsertionPosition(
      selectedTable.tableStart,
      precedingRowSizes,
    ),
    rowType.create(null, cells),
  );


  tr.setSelection(
    TextSelection.near(
      tr.doc.resolve(
        firstCellPosition(selectedTable.tableStart, precedingRowSizes),
      ),
    ),
  );
  dispatch(tr.scrollIntoView());
  return true;
}





























export function tableTabKey(
  state: EditorState,
  dispatch: ((tr: Transaction) => void) | undefined,
  event: {
    key: string;
    keyCode: number;
    shiftKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
  },
  composing: boolean,
): boolean {
  if (composing) return false;
  if (event.ctrlKey || event.altKey || event.metaKey) return false;


  if (event.key !== "Tab" && event.keyCode !== 9) return false;
  return handleTableTab(state, dispatch, event.shiftKey);
}





export function createTableTabPlugin(): Plugin {
  return new Plugin({
    key: tableTabPluginKey,
    props: {
      handleKeyDown: (view, event) =>
        tableTabKey(view.state, (tr) => view.dispatch(tr), event, view.composing),
    },
  });
}







export function tableTab() {
  return $prose(() => createTableTabPlugin());
}
