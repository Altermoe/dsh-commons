/**
 * Chinese strings owned by the IM shell, shared primitives and the
 * capability-channel screens. Screen areas own their own fragments.
 * @module
 */

export const IM_SHELL_ZH: Record<string, string> = {
  // Shell / navigation
  Actions: '操作',
  Cancel: '取消',
  Chats: '聊天',
  Create: '新建',
  Profile: '资料',
  'My profile': '我的',
  Help: '帮助',
  'Main navigation': '主导航',
  'Resize section navigation': '调整功能内导航宽度',
  'Select a chat': '选择一个聊天',
  'Select a member': '选择一位成员',
  'Select a setting': '选择一项设置',
  Search: '搜索',
  'Clear search': '清除搜索',
  'Loading…': '正在加载…',
  'Search members': '搜索成员',
  'New group': '新建群组',
  'New channel': '新建频道',
  'New community': '新建社区',
  Back: '返回',
  Close: '关闭',
  More: '更多',
  Commons: 'Commons',
  'Commons capabilities': 'Commons 能力',
  // Community model labels
  Today: '今天',
  Yesterday: '昨天',
  Photo: '图片',
  Video: '视频',
  'Voice message': '语音消息',
  Audio: '音频',
  File: '文件',
  Sticker: '贴纸',
  GIF: 'GIF',
  Poll: '投票',
  You: '你',
  Channel: '频道',
  Group: '群组',
  Community: '社区',
  'Saved Messages': '收藏夹',
  online: '在线',
  offline: '离线',
  'last seen {time}': '最后在线 {time}',
  '{count} subscribers': '{count} 位订阅者',
  'Scopes ({count})': '{count} 项权限',
  '{count} members': '{count} 位成员',
  'Not configured': '未配置',
  'not configured': '未配置',
  'admin: on': '管理：开',
  'admin: off': '管理：关',
  // Capability channels
  'Capability channels': '能力频道',
  'This capability channel is no longer published.': '该能力频道已不再发布。',
  'Refresh the catalog to see the current channels.': '刷新目录以查看当前频道。',
  'No description published for this capability.': '该能力未发布描述。',
  Views: '浏览',
  'Enable for this session': '在本会话启用',
  'Disable for this session': '在本会话停用',
  'Enabled for this session': '已在本会话启用',
  Provider: '提供方',
  Owner: '所有者',
  local: '本机',
  none: '无',
  Function: '功能',
  'Channel details': '频道详情',
  'Channel detail tabs': '频道详情标签页',
  'No media shared in this channel.': '该频道没有分享媒体。',
  'No files shared in this channel.': '该频道没有分享文件。',
  'No links shared in this channel.': '该频道没有分享链接。',
  'The capability catalog carries no shared content in the MVP.': 'MVP 中能力目录不携带共享内容。',
  'Local node': '本机节点',
  Peers: '节点',
  '{count} entries dropped by verification': '{count} 个条目未通过校验被丢弃',
  Mute: '静音',
  Unmute: '取消静音',
  Muted: '已静音',
  Unmuted: '已取消静音',
  Tools: '工具',
  Invoke: '调用',
  // Commons screens
  'Session tools': '会话工具',
  'Choose what the assistant can use in this chat': '选择助手在当前会话中可用的工具',
  'Open Commons from a chat to manage its tools': '从 DSH 对话打开 Commons 管理工具',
  'Tools you add are available to the assistant in that chat.':
    '添加的工具可由该会话中的助手使用。',
  'Available to the assistant in this chat': '当前会话可用',
  'Look up capabilities': '查找能力',
  'Built-in catalog search': '内置的目录查询工具',
  'No extra tools are enabled. Open a capability below to see if you can add it.':
    '当前没有额外工具。打开下方的能力，查看是否可以添加。',
  'Browse capabilities': '浏览能力',
  'Run a capability': '运行能力',
  'Send a request to another node and see the result': '向其他节点发送请求并查看结果',
  'No remote nodes available': '没有可用的远程节点',
  'Connect this Commons installation to another node before running a capability.':
    '连接到其他 Commons 节点后，即可运行对方提供的能力。',
  'Manage node': '节点管理',
  'Add a node or claim administrator access': '添加节点或领取管理员权限',
  'Select a node': '选择节点',
  Guest: '访客',
  Administrator: '管理员',
  'Add node': '添加节点',
  'Edit node': '编辑节点',
  'Save node': '保存节点',
  'Node settings': '节点设置',
  'Community operator grants': '社区运营授权',
  'Grant an active member access to discovery settings and invitations for one community. The member must verify their Passkey in Community accounts.':
    '允许一位当前成员管理指定社区的发现设置与邀请。成员须在「社区账号」验证通行密钥。',
  'Search communities': '搜索社区',
  'No matching communities on this node.': '此节点没有符合搜索条件的社区。',
  'Change community': '更改社区',
  'Search members by display name': '按显示名搜索成员',
  'No active members match your search.': '没有符合搜索条件的当前成员。',
  'Account ending in {suffix}': '账号 ID 尾号 {suffix}',
  'Already authorized': '已获授权',
  'Grant community management': '授予社区管理权限',
  'Grant {member} ({account}) access to discovery settings and invitations for {community}?':
    '授予 {member}（{account}）管理「{community}」发现设置与邀请的权限？',
  'Grant access': '授予权限',
  'The community selection changed. Choose the community and member again.':
    '所选社区已变化。请重新选择社区和成员。',
  'Granting community management…': '正在授予社区管理权限…',
  'Community management granted to {member}.': '已向 {member} 授予社区管理权限。',
  'The community member list changed. Search again and select a current member.':
    '社区成员列表已变化。请重新搜索并选择当前成员。',
  'The node cannot grant operating permissions in this community. Ask the node administrator to check that its service package is active.':
    '节点无法为此社区授予运营权限。请联系节点管理员检查服务包是否处于启用状态。',
  'This node does not offer community operator grants. Ask the node administrator to check that the community service is enabled and the node is up to date.':
    '该节点未提供社区运营授权。请联系节点管理员确认社区服务已启用且节点已更新。',
  'The node could not confirm the community operator request. Reopen the community and try again.':
    '节点无法确认社区运营授权请求。请重新打开社区后重试。',
  'Could not check node features': '无法检查节点功能',
  'Check the node address and connection, then retry. If the problem persists, ask the node administrator to verify the service and your credential.':
    '请检查节点地址和连接后重试。如果问题持续，请联系节点管理员检查服务和你的凭证。',
  'Check again': '重新检测',
  'Server {version} · {endpoint}': '服务端 {version} · {endpoint}',
  'Current server version {current}.': '当前服务端版本为 {current}。',
  'This feature requires a Commons server build with support from version {minimum}. Ask the node administrator to check the deployment, then check again.':
    '此功能需要带有对应功能的 Commons 服务端（最低 {minimum}）。请联系节点管理员核对部署后重新检测。',
  'This feature requires Commons server {minimum} or later. Ask the node administrator to upgrade the server, then check again.':
    '此功能需要 Commons 服务端 {minimum} 或更高版本。请联系节点管理员升级后重新检测。',
  'Node name': '节点名称',
  'Connection name': '连接名称',
  'Basic information': '基本信息',
  'Capability audit logs': '能力调用审计日志',
  'Log size limit (MiB)': '日志体积限制（MiB）',
  'Log retention (days)': '日志保留时间（天）',
  'File upload limit (MiB)': '上传文件体积限制（MiB）',
  'Chat history retention (days)': '聊天记录保留时间（天）',
  'Use 0 for no size limit. Maintenance removes the oldest entries first.':
    '填 0 表示不限制体积。定期清理时会优先删除最早的日志。',
  'Use 0 for no expiry.': '填 0 表示永久保留。',
  'Use 0 for the deployment limit. Choose a lower value to tighten the limit.':
    '填 0 使用部署上限。自定义值只能降低该上限。',
  '{hint} Current effective limit: {limit} MiB.': '{hint} 当前生效上限为 {limit} MiB。',
  'Use 0 to keep messages indefinitely. Maintenance deletes older messages from all community rooms on this node.':
    '填 0 表示永久保留。定期清理会删除本节点所有社区房间中超过保留期限的消息。',
  'Node settings saved.': '节点设置已保存。',
  'The node settings changed since you opened this page. Reload the latest settings to discard your draft, then apply your changes again.':
    '此页面打开后，节点设置已被修改。请重新加载最新设置以丢弃当前草稿，再重新填写并保存。',
  'The host returned incomplete node status. Reload the node details.':
    'DSH 宿主返回的节点状态不完整。请重新打开节点。',
  'DSH could not confirm the node settings. Reopen the node and check its settings.':
    'DSH 无法确认节点设置。请重新打开节点并核对当前设置。',
  'This node does not support editing its settings. Ask the node administrator to upgrade Commons, then reopen the node.':
    '此节点暂不支持编辑设置。请联系节点管理员升级 Commons，然后重新打开此节点。',
  'The node rejected these settings. Check the node name and allowed limits, then try again.':
    '节点拒绝了此次设置。请核对节点名称和各项限制后重试。',
  'The node denied administrator access. Return to the node list to check your access, or ask the node administrator to check your credential before retrying.':
    '节点拒绝了管理员访问。请返回节点列表确认访问权限，或联系节点管理员核对凭证后重试。',
  'Return to node list': '返回节点列表',
  'Reload node list': '重新加载节点列表',
  'Credential verification failed': '凭证校验失败',
  'Credential recovery for {node}': '{node} 的凭证恢复',
  'Retry verification': '重试校验',
  'Replace credential': '更换凭证',
  'New management credential': '新管理凭证',
  'Verify and save credential': '校验并保存凭证',
  'Administrator access verified.': '管理员权限已验证。',
  'Management credential saved.': '管理凭证已保存。',
  'The node refused this profile’s credential. Retry verification or ask the node administrator for a replacement.':
    '节点拒绝了当前 DSH 配置保存的凭证。请重试校验，或联系节点管理员获取新的凭证。',
  'Could not verify this node’s credential. Check its connection, then retry verification.':
    '无法校验此节点的凭证。请检查节点连接，然后重试校验。',
  'DSH could not confirm the credential replacement. Retry verification before submitting it again.':
    'DSH 无法确认凭证是否已更换。请先重试校验，再决定是否重新提交。',
  'Local node administration is disabled. Enable it in Plugin settings, then return here to replace the credential.':
    '本机节点管理未启用。请在插件设置里启用节点管理，再返回此处更换凭证。',
  'IAM access token': 'IAM 访问令牌',
  'No nodes have been added yet.': '尚未添加节点。',
  'This node list is read-only. Ask the DSH administrator to enable storage for node connections and credentials.':
    '节点列表只读。要添加或编辑节点，请联系 DSH 管理员，为当前配置启用节点和凭证存储。',
  'No local node is configured': '尚未配置本机节点',
  'Open plugin settings and enter the local node address.': '打开插件设置，填写本机节点地址。',
  'Node saved.': '节点已保存。',
  'Saving…': '正在保存…',
  'The host returned an incomplete node list. Reload the list.':
    'DSH 宿主返回的节点列表不完整，请重试。',
  'The host did not confirm the save. Return to the node list and check the connection before trying again.':
    'DSH 宿主尚未确认保存结果。请返回列表核对节点资料，再决定是否重试。',
  'The node rejected the credential. Ask its administrator to check the token and authentication method. IAM tokens need dsh.admin permission.':
    '节点拒绝了当前凭证。请联系该节点的管理员核对令牌和认证方式。使用 IAM 时，令牌须具有 dsh.admin 权限。',
  'This credential lacks node management permission. Ask the node administrator for an admin token or an IAM token with dsh.admin permission.':
    '当前凭证没有节点管理权限。请向该节点的管理员索取有效的管理令牌，或具有 dsh.admin 权限的 IAM 访问令牌。',
  'This node connection changed. Return to the node list and select it again.':
    '节点资料已更新。请返回列表，重新选择该节点。',
  'This node connection is no longer available. Return to the node list and select another node.':
    '节点已从列表中移除。请返回列表，重新选择节点。',
  'The node list is unavailable. Ask the DSH profile administrator to check the profile directory and its permissions.':
    '无法读取节点列表。请联系 DSH 管理员检查当前配置目录及其读写权限。',
  'The node credential is unavailable. Ask the DSH profile administrator to check credential storage, then enter the credential again.':
    '无法读取或保存节点凭证。请联系 DSH 管理员检查凭证存储，再重新填写令牌。',
  'Could not reach this node. Check its address and ask the node administrator to verify connectivity from DSH.':
    '无法连接此节点。请核对地址，并请该节点的管理员检查 DSH 宿主到节点的网络连接。',
  'This address is already saved. Edit the existing node.':
    '此地址已添加。请返回列表，选择已有节点进行编辑。',
  'Enter a credential issued for this node and authentication method.':
    '请填写与此节点和认证方式对应的令牌。',
  'Some node details are invalid. Check the name and HTTP or HTTPS address before saving again.':
    '节点资料无效。请核对节点名称和 HTTP 或 HTTPS 地址，再次保存。',
  'Root administrator': 'root 管理员',
  'Claim root administrator': '领取 root 管理员',
  'Setup code': '领取凭证',
  'Paste the full line beginning with dsh-setup-.': '粘贴以 dsh-setup- 开头的整行。',
  'Claiming…': '正在领取…',
  'If you run this node, open its Docker container logs. Copy the root setup code and paste it below.':
    '如果此节点由你部署，请打开它的 Docker 容器日志，复制领取凭证并粘贴到下方。',
  'You are the root administrator': '你已成为 root 管理员',
  'Root access has already been claimed': '此节点的 root 管理员权限已被领取',
  'Open this node in the DSH profile that claimed access, or ask the person who runs the node to help you regain access.':
    '请用领取权限时的 DSH 配置打开此节点，或联系节点部署者协助恢复访问。',
  'Root access is unavailable': '此节点暂时无法领取 root 管理员权限',
  'Ask the person who runs this node to check whether it supports claiming root access and whether setup is enabled.':
    '请联系节点部署者，确认此节点的版本支持领取 root 管理员权限，并检查部署配置。',
  'Could not check administrator access': '无法确认管理员权限',
  'DSH could not read or save root access. Ask the DSH administrator to check credential storage, then try again.':
    'DSH 无法读取或保存 root 管理员凭证。请联系 DSH 管理员检查凭证存储，再重试。',
  'Root access requires a secure connection. Update the node address to HTTPS, or use a loopback address if the node runs on this computer.':
    '领取 root 管理员权限需要安全连接。请在节点地址中使用 HTTPS。如果节点与 DSH 同机运行，也可使用 127.0.0.1 这样的本机地址。',
  'This address now points to a different node. Ask the person who runs it to confirm the correct address, then reopen the node from the list.':
    '此地址现在指向另一个节点。请联系节点部署者核对正确的地址，再从列表重新打开节点。',
  'That setup code was rejected. Copy the current code from this node’s Docker logs and paste it again.':
    '节点拒绝了领取凭证。请从此节点的 Docker 容器日志中复制当前凭证，再粘贴重试。',
  'DSH could not confirm administrator access. Check the node status and try again.':
    'DSH 无法确认管理员权限。请返回节点列表重新打开此节点，再检查领取结果。',
  Retry: '重试',
  'Request failed: {message}': '请求失败：{message}',
  Refresh: '刷新',
  Loading: '加载中',
  // Shared primitive labels
  Clear: '清除',
};
