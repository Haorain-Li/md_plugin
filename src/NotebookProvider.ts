// NotebookProvider.ts
import * as vscode from 'vscode';
import { NotebookPanel } from './NotebookPanel';

export class NotebookProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
    private _onDidChangeTreeData = new vscode.EventEmitter<vscode.TreeItem | undefined>();
    readonly onDidChangeTreeData = this._onDidChangeTreeData.event;
    
    public currentPanel: NotebookPanel | undefined;
    
    constructor(private context: vscode.ExtensionContext) {}
    
    refresh(): void {
        this._onDidChangeTreeData.fire(undefined);
    }
    
    getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
        return element;
    }
    
    getChildren(element?: vscode.TreeItem): Thenable<vscode.TreeItem[]> {
        const items = [
            new vscode.TreeItem('打开记事本', vscode.TreeItemCollapsibleState.None),
            new vscode.TreeItem('保存', vscode.TreeItemCollapsibleState.None),
            new vscode.TreeItem('导出为HTML', vscode.TreeItemCollapsibleState.None)
        ];
        
        // 为每个项目设置命令
        items[0].command = {
            command: 'markdownNotebook.open',
            title: '打开记事本'
        };
        
        items[1].command = {
            command: 'markdownNotebook.save',
            title: '保存记事本'
        };
        
        items[2].command = {
            command: 'markdownNotebook.exportHTML',
            title: '导出为HTML'
        };
        
        return Promise.resolve(items);
    }
    
    createOrShowPanel() {
        if (this.currentPanel) {
            this.currentPanel.reveal();
        } else {
            this.currentPanel = NotebookPanel.createOrShow(this.context);
            
            // 当面板关闭时清除引用
            if (this.currentPanel) {
                const disposable = this.currentPanel.onDidDispose(() => {
                    this.currentPanel = undefined;
                    disposable.dispose();
                });
                this.context.subscriptions.push(disposable);
            }
        }
    }
}