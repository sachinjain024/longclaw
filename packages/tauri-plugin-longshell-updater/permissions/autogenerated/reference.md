## Default Permission

Lets a window ask whether a newer version of the app exists, download and
verify it, install it and restart, and open the app's download page and its
release notes in the browser. No command takes an address, a key or a file:
the app sets those in Rust.

#### This default permission set includes the following:

- `allow-status`
- `allow-check`
- `allow-next-check`
- `allow-download`
- `allow-install`
- `allow-open-download-page`
- `allow-open-release-notes`

## Permission Table

<table>
<tr>
<th>Identifier</th>
<th>Description</th>
</tr>


<tr>
<td>

`longshell-updater:allow-check`

</td>
<td>

Enables the check command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-check`

</td>
<td>

Denies the check command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:allow-download`

</td>
<td>

Enables the download command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-download`

</td>
<td>

Denies the download command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:allow-install`

</td>
<td>

Enables the install command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-install`

</td>
<td>

Denies the install command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:allow-next-check`

</td>
<td>

Enables the next_check command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-next-check`

</td>
<td>

Denies the next_check command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:allow-open-download-page`

</td>
<td>

Enables the open_download_page command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-open-download-page`

</td>
<td>

Denies the open_download_page command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:allow-open-release-notes`

</td>
<td>

Enables the open_release_notes command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-open-release-notes`

</td>
<td>

Denies the open_release_notes command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:allow-status`

</td>
<td>

Enables the status command without any pre-configured scope.

</td>
</tr>

<tr>
<td>

`longshell-updater:deny-status`

</td>
<td>

Denies the status command without any pre-configured scope.

</td>
</tr>
</table>
