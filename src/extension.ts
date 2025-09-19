// extension.ts
import * as vscode from 'vscode';
import { NotebookPanel } from './NotebookPanel';
import { NotebookProvider } from './NotebookProvider'; 

export async function activate(context: vscode.ExtensionContext) {
    // 确保资源目录存在
    // const mediaPath = path.join(context.extensionPath, 'media');
    // if (!fs.existsSync(mediaPath)) {
    //     fs.mkdirSync(mediaPath);
    // }
    
    // 注册侧边栏视图
    const notebookProvider = new NotebookProvider(context);
    vscode.window.registerTreeDataProvider('markdownNotebookView', notebookProvider);
    
    // 注册命令打开记事本
    context.subscriptions.push(
        vscode.commands.registerCommand('markdownNotebook.open', () => {
            notebookProvider.createOrShowPanel();
        })
    );
    
    // 注册命令保存记事本
    context.subscriptions.push(
        vscode.commands.registerCommand('markdownNotebook.save', async () => {
            if (notebookProvider.currentPanel) {
                try {
                    await notebookProvider.currentPanel.saveContent();
                } catch (error) {
                    vscode.window.showErrorMessage(`保存失败: ${(error as Error).message}`);
                }
            } else {
                vscode.window.showWarningMessage('没有打开的记事本');
            }
        })
    );
    
    // 注册命令导出为HTML
    context.subscriptions.push(
        vscode.commands.registerCommand('markdownNotebook.exportHTML', async () => {
            if (notebookProvider.currentPanel) {
                try {
                    await notebookProvider.currentPanel.exportAsHTML();
                } catch (error) {
                    vscode.window.showErrorMessage(`导出失败: ${(error as Error).message}`);
                }
            } else {
                vscode.window.showWarningMessage('没有打开的记事本');
            }
        })
    );
}

export function deactivate() {}