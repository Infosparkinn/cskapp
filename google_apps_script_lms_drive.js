/**
 * CSK Academy & InfoSpark LMS — Google Drive Auto-Upload Endpoint
 * Setup (one-time, 100% Free):
 * 1. Go to https://script.google.com/ -> New Project
 * 2. Paste this entire code and save (Ctrl+S)
 * 3. Optional: Set ROOT_FOLDER_ID below to a specific Drive folder ID
 *    (leave empty to auto-create "CSK_InfoSpark_LMS_PDFs" in My Drive)
 * 4. Optional: Set SECRET_TOKEN below if you want extra protection
 * 5. Click Deploy -> New deployment -> Select type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 6. Authorize Drive access, then copy the Web app URL (ends in /exec)
 * 7. Paste that URL inside the app: LMS -> Setup Google Drive -> Save & Sync
 */

var ROOT_FOLDER_ID = '';   // Optional: paste your target Google Drive Folder ID
var SECRET_TOKEN = '';     // Optional: must match the token entered in the app

/**
 * Run THIS function (not getOrCreateFolder) if you want to test & authorize Drive access in the editor.
 */
function testSetup() {
  var rootFolder = ROOT_FOLDER_ID
    ? DriveApp.getFolderById(ROOT_FOLDER_ID)
    : getOrCreateFolder(DriveApp.getRootFolder(), 'CSK_InfoSpark_LMS_PDFs');
  Logger.log('SUCCESS! Target Drive folder ready: ' + rootFolder.getName() + ' (' + rootFolder.getUrl() + ')');
}

function getOrCreateFolder(parent, name) {
  var base = parent || DriveApp.getRootFolder();
  var clean = String(name || 'General').replace(/[\\/:*?"<>|]/g, '-').trim();
  var iter = base.getFoldersByName(clean);
  if (iter.hasNext()) return iter.next();
  return base.createFolder(clean);
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse({ ok: true, service: 'CSK & InfoSpark LMS Google Drive Uploader' });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || '{}');

    if (SECRET_TOKEN && body.secretToken !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: 'Unauthorized: Secret token mismatch.' });
    }

    if (!body.base64 || !body.fileName) {
      return jsonResponse({ ok: false, error: 'Missing fileName or PDF data.' });
    }

    var targetRootId = (body.folderId && String(body.folderId).trim()) || ROOT_FOLDER_ID;
    var rootFolder = targetRootId
      ? DriveApp.getFolderById(targetRootId)
      : getOrCreateFolder(DriveApp.getRootFolder(), 'CSK_InfoSpark_LMS_PDFs');

    var courseFolder = getOrCreateFolder(rootFolder, body.courseName || 'General Course');
    var categoryFolder = getOrCreateFolder(courseFolder, body.category || 'Study Materials');

    var bytes = Utilities.base64Decode(body.base64);
    var fileName = String(body.fileName).trim();
    if (!/\.pdf$/i.test(fileName)) fileName += '.pdf';

    var blob = Utilities.newBlob(bytes, 'application/pdf', fileName);
    var file = categoryFolder.createFile(blob);

    // Allow anyone with link to view/download PDF inside the app
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    file.setDescription(
      'Course: ' + (body.courseName || 'N/A') +
      ' | Category: ' + (body.category || 'Study Materials') +
      ' | Uploaded by: ' + (body.uploadedBy || 'Staff')
    );

    var id = file.getId();
    return jsonResponse({
      ok: true,
      fileId: id,
      fileName: file.getName(),
      viewUrl: 'https://drive.google.com/file/d/' + id + '/view?usp=sharing',
      previewUrl: 'https://drive.google.com/file/d/' + id + '/preview',
      downloadUrl: 'https://drive.google.com/uc?export=download&id=' + id
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
