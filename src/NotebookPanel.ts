// NotebookPanel.ts
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';

let marked: any = null;

export class NotebookPanel {
    public static currentPanel: NotebookPanel | undefined;
    private readonly _panel: vscode.WebviewPanel;
    private _disposables: vscode.Disposable[] = [];
    private _content: string = '# 欢迎使用 Markdown 记事本\n\n开始记录你的想法...';
    private _onDidDispose = new vscode.EventEmitter<void>();
    public readonly onDidDispose = this._onDidDispose.event;
    private _lastSaveUri: vscode.Uri | null = null; // 记住上次保存位置
    private _webviewReady = false; // 添加Webview就绪标志
    private _context: vscode.ExtensionContext; // 保存上下文引用

    private constructor(context: vscode.ExtensionContext) {
        this._context = context;
        
        // 尝试从持久化状态恢复内容
        const savedContent = this._context.workspaceState.get<string>('notebookContent');
        if (savedContent) {
            this._content = savedContent;
        }
        
        this._panel = vscode.window.createWebviewPanel(
            'markdownNotebook',
            'Markdown 记事本',
            vscode.ViewColumn.Beside,
            {
                enableScripts: true,
                localResourceRoots: [vscode.Uri.file(path.join(context.extensionPath, 'media'))],
                retainContextWhenHidden: true // 关键修复：保持上下文在隐藏时
            }
        );
        
        this._panel.onDidDispose(() => {
            this.dispose();
            this._onDidDispose.fire(); // 触发 dispose 事件
        }, null, this._disposables);

        this._panel.webview.html = this.getWebviewContent();
        
        // 处理来自 Webview 的消息
        this._panel.webview.onDidReceiveMessage(
            message => {
                switch (message.command) {
                    case 'updateContent':
                        this._content = message.content;
                        // 保存到持久化状态
                        this._context.workspaceState.update('notebookContent', this._content);
                        return;
                    case 'saveRequest':
                        this.saveContent();
                        return;
                    case 'exportHTMLRequest':
                        this.exportAsHTML();
                        return;
                    case 'autoSaveRequest':
                        this.autoSave();
                        return;
                    case 'webviewReady':
                        this._webviewReady = true;
                        return;
                    case 'error':
                        vscode.window.showErrorMessage(`Webview错误: ${message.message}`);
                        return;
                }
            },
            null,
            this._disposables
        );
        
        // 添加面板状态变化监听器
        this._panel.onDidChangeViewState(e => {
            if (e.webviewPanel.visible) {
                // 面板变为可见时刷新内容
                this.refreshWebviewContent();
            }
        }, null, this._disposables);
    }
    
    public static createOrShow(context: vscode.ExtensionContext): NotebookPanel {
        if (NotebookPanel.currentPanel) {
            NotebookPanel.currentPanel.reveal();
            return NotebookPanel.currentPanel;
        } else {
            NotebookPanel.currentPanel = new NotebookPanel(context);
            return NotebookPanel.currentPanel;
        }
    }
    
    public reveal() {
        this._panel.reveal(vscode.ViewColumn.Beside);
    }
    
    // 刷新Webview内容
    private refreshWebviewContent() {
        if (this._panel && this._panel.webview) {
            this._panel.webview.html = this.getWebviewContent();
        }
    }
    
    // 改进的保存方法
    public async saveContent() {
        try {
            // 确保获取最新内容
            await this.updateContentFromWebview();
        } catch (error) {
            vscode.window.showErrorMessage(`获取内容失败: ${(error as Error).message}`);
            return;
        }
        
        // 如果有上次保存位置，直接使用
        if (this._lastSaveUri) {
            try {
                const data = Buffer.from(this._content, 'utf8');
                await vscode.workspace.fs.writeFile(this._lastSaveUri, data);
                vscode.window.showInformationMessage(`已保存到 ${this._lastSaveUri.fsPath}`);
                return;
            } catch (err) {
                // 如果保存失败，继续显示保存对话框
                vscode.window.showErrorMessage(`保存失败: ${(err as Error).message}`);
            }
        }
        
        // 没有保存位置时显示对话框
        const fileUri = await vscode.window.showSaveDialog({
            filters: { 'Markdown Files': ['md'] },
            saveLabel: '保存'
        });
        
        if (fileUri) {
            try {
                const data = Buffer.from(this._content, 'utf8');
                await vscode.workspace.fs.writeFile(fileUri, data);
                this._lastSaveUri = fileUri; // 记住保存位置
                vscode.window.showInformationMessage(`已保存到 ${fileUri.fsPath}`);
            } catch (err) {
                vscode.window.showErrorMessage(`保存失败: ${(err as Error).message}`);
            }
        }
    }
    
    // 自动保存方法
    private async autoSave() {
        if (this._lastSaveUri) {
            try {
                await this.updateContentFromWebview();
                const data = Buffer.from(this._content, 'utf8');
                await vscode.workspace.fs.writeFile(this._lastSaveUri, data);
            } catch (err) {
                console.error('自动保存失败', err);
            }
        }
    }
    
    // 确保从Webview获取最新内容
    private async updateContentFromWebview(maxRetries: number = 3): Promise<void> {
        // 等待Webview就绪
        if (!this._webviewReady) {
            await new Promise(resolve => setTimeout(resolve, 500));
            return this.updateContentFromWebview(maxRetries);
        }
        
        return new Promise<void>((resolve, reject) => {
            // 设置超时处理
            const timeout = setTimeout(() => {
                disposable.dispose();
                if (maxRetries > 0) {
                    console.log(`获取内容超时，重试剩余次数: ${maxRetries}`);
                    this.updateContentFromWebview(maxRetries - 1).then(resolve).catch(reject);
                } else {
                    reject(new Error('获取内容超时'));
                }
            }, 5000);
            
            // 向Webview发送消息请求最新内容
            this._panel.webview.postMessage({ command: 'getContent' });
            
            // 设置监听器接收内容更新
            const disposable = this._panel.webview.onDidReceiveMessage(message => {
                if (message.command === 'updateContent') {
                    this._content = message.content;
                    clearTimeout(timeout);
                    disposable.dispose();
                    resolve();
                }
            });
        });
    }
    
    public async exportAsHTML() {
        try {
            // 确保获取最新内容
            await this.updateContentFromWebview();
        } catch (error) {
            vscode.window.showErrorMessage(`获取内容失败: ${(error as Error).message}`);
            return;
        }
        
        // 确保 marked 已加载
        if (!marked) {
            marked = await import('marked');
        }
        
        const htmlContent = `
            <!DOCTYPE html>
            <html>
            <head>
                <meta charset="UTF-8">
                <title>Markdown 导出</title>
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/github-markdown-css/5.1.0/github-markdown.min.css">
                <style>
                    .markdown-body { box-sizing: border-box; min-width: 200px; max-width: 980px; margin: 0 auto; padding: 45px; }
                    @media (max-width: 767px) { .markdown-body { padding: 15px; } }
                </style>
            </head>
            <body class="markdown-body">
                ${marked.parse(this._content)}
            </body>
            </html>
        `;
        
        const fileUri = await vscode.window.showSaveDialog({
            filters: { 'HTML Files': ['html'] },
            saveLabel: '导出'
        });
        
        if (fileUri) {
            try {
                const data = Buffer.from(htmlContent, 'utf8');
                await vscode.workspace.fs.writeFile(fileUri, data);
                vscode.window.showInformationMessage(`已导出到 ${fileUri.fsPath}`);
            } catch (err) {
                vscode.window.showErrorMessage(`导出失败: ${(err as Error).message}`);
            }
        }
    }
    
    private getWebviewContent(): string {
        return `
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Markdown 记事本</title>
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/codemirror.min.css">
                <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/theme/material.min.css">
                <script src="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/codemirror.min.js"></script>
                <script src="https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.2/mode/markdown/markdown.min.js"></script>
                <script src="https://cdnjs.cloudflare.com/ajax/libs/marked/4.0.2/marked.min.js"></script>
                <style>
                    body { 
                        margin: 0; 
                        padding: 0; 
                        font-family: Arial, sans-serif; 
                        height: 100vh;
                        display: flex;
                        flex-direction: column;
                    }
                    .toolbar { 
                        padding: 10px; 
                        background: #f5f5f5; 
                        border-bottom: 1px solid #ddd; 
                        flex-shrink: 0;
                        display: flex;
                        justify-content: space-between;
                    }
                    .container { 
                        display: flex; 
                        flex-direction: column;
                        flex: 1;
                        overflow: hidden;
                    }
                    .editor-pane, .preview-pane { 
                        flex: 1; 
                        width: 100%; 
                        overflow: auto; 
                    }
                    .editor-pane { 
                        border-bottom: 1px solid #ccc;
                        position: relative;
                    }
                    .preview-pane { 
                        padding: 20px; 
                    }
                    button { 
                        padding: 5px 10px; 
                        margin-right: 10px; 
                        cursor: pointer; 
                        background: #0078d4;
                        color: white;
                        border: none;
                        border-radius: 3px;
                    }
                    button:hover {
                        background: #0063ad;
                    }
                    .CodeMirror {
                        height: 100%;
                        position: absolute;
                        top: 0;
                        left: 0;
                        right: 0;
                        bottom: 0;
                    }
                    .status-bar {
                        padding: 5px 10px;
                        background: #f5f5f5;
                        border-top: 1px solid #ddd;
                        font-size: 12px;
                        color: #666;
                    }
                </style>
            </head>
            <body>
                <div class="toolbar">
                    <div>
                        <button id="saveBtn">保存</button>
                        <button id="exportBtn">导出为HTML</button>
                    </div>
                    <div id="status">未保存</div>
                </div>
                
                <div class="container">
                    <div class="editor-pane">
                        <textarea id="editor">${this._content}</textarea>
                    </div>
                    <div class="preview-pane" id="preview"></div>
                </div>
                
                <div class="status-bar">
                    <span id="charCount">0 字符</span> | 
                    <span id="wordCount">0 单词</span> | 
                    <span id="lineCount">1 行</span>
                </div>
                
                <script>
                    // 获取 VS Code API 对象
                    const vscode = acquireVsCodeApi();
                    
                    // 初始化函数
                    function initializeWebview() {
                        try {
                            // 初始化编辑器
                            const editor = CodeMirror.fromTextArea(document.getElementById('editor'), {
                                mode: 'markdown',
                                theme: 'material',
                                lineNumbers: true,
                                lineWrapping: true
                            });
                            
                            const preview = document.getElementById('preview');
                            const statusElement = document.getElementById('status');
                            const charCountElement = document.getElementById('charCount');
                            const wordCountElement = document.getElementById('wordCount');
                            const lineCountElement = document.getElementById('lineCount');
                            
                            // 确保元素存在
                            if (!preview || !statusElement || !charCountElement || 
                                !wordCountElement || !lineCountElement) {
                                throw new Error('无法找到必要的DOM元素');
                            }
                            
                            // 更新预览函数
                            function updatePreview() {
                                try {
                                    preview.innerHTML = marked.parse(editor.getValue());
                                } catch (error) {
                                    console.error('更新预览失败:', error);
                                    preview.innerHTML = '<p>预览渲染失败</p>';
                                }
                            }
                            
                            // 更新统计信息函数
                            function updateStats() {
                                const content = editor.getValue();
                                const charCount = content.length;
                                const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
                                const lineCount = editor.lineCount();
                                
                                charCountElement.textContent = charCount + ' 字符';
                                wordCountElement.textContent = wordCount + ' 单词';
                                lineCountElement.textContent = lineCount + ' 行';
                            }
                            
                            // 编辑器变化事件
                            editor.on('change', () => {
                                updatePreview();
                                updateStats();
                                
                                // 发送内容更新到扩展
                                vscode.postMessage({
                                    command: 'updateContent',
                                    content: editor.getValue()
                                });
                                
                                // 请求自动保存
                                vscode.postMessage({ command: 'autoSaveRequest' });
                                
                                // 更新状态
                                statusElement.textContent = '已修改';
                            });
                            
                            // 绑定按钮事件
                            document.getElementById('saveBtn').addEventListener('click', () => {
                                vscode.postMessage({ command: 'saveRequest' });
                                statusElement.textContent = '保存中...';
                            });
                            
                            document.getElementById('exportBtn').addEventListener('click', () => {
                                vscode.postMessage({ command: 'exportHTMLRequest' });
                            });
                            
                            // 处理来自扩展的getContent消息
                            window.addEventListener('message', event => {
                                const message = event.data;
                                if (message.command === 'getContent') {
                                    // 当收到获取内容的请求时，发送当前内容
                                    vscode.postMessage({
                                        command: 'updateContent',
                                        content: editor.getValue()
                                    });
                                }
                            });
                            
                            // 初始渲染
                            updatePreview();
                            updateStats();
                            
                            // 设置自动保存定时器（每30秒）
                            setInterval(() => {
                                vscode.postMessage({ command: 'autoSaveRequest' });
                            }, 30000);
                            
                            // 通知扩展Webview已就绪
                            vscode.postMessage({ command: 'webviewReady' });
                        } catch (error) {
                            console.error('Webview初始化失败:', error);
                            vscode.postMessage({
                                command: 'error',
                                message: 'Webview初始化失败: ' + error.message
                            });
                        }
                    }
                    
                    // 等待所有资源加载完成
                    if (document.readyState === 'complete') {
                        initializeWebview();
                    } else {
                        window.addEventListener('load', initializeWebview);
                    }
                </script>
            </body>
            </html>
        `;
    }
    
    public dispose() {
        // 保存内容到持久化状态
        this._context.workspaceState.update('notebookContent', this._content);
        
        NotebookPanel.currentPanel = undefined;
        this._panel.dispose();
        while (this._disposables.length) {
            const disposable = this._disposables.pop();
            if (disposable) {
                disposable.dispose();
            }
        }
        this._onDidDispose.fire(); // 确保触发 dispose 事件
    }
}