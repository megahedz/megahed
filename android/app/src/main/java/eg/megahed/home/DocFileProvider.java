package eg.megahed.home;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * مكان الكاميرا بتكتب فيه الصورة: content://eg.megahed.home.files/picked/<اسم الملف> جوّه cache
 * البرنامج. ليه ده موجود: تطبيق الكاميرا مش بيقدر يكتب في ملف البرنامج مباشرة (أندرويد ٧+
 * بيرفض file:// لغيره)، وبنحتاج URI من نوع content:// عشان ياخد إذن كتابة لحظي — ومن غير أي
 * إذن تخزين في المانيفست.
 */
public class DocFileProvider extends ContentProvider {
    static final String AUTHORITY = "eg.megahed.home.files";
    static final String PREFIX = "picked";

    /** الـURI اللي بيتسلّم للكاميرا، والملف اللي بتكتب فيه. */
    static Uri uriFor(Context ctx, File f) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(PREFIX).appendPath(f.getName()).build();
    }

    static File dir(Context ctx) { return new File(ctx.getCacheDir(), PREFIX); }

    private File resolve(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || name.isEmpty() || name.contains("/") || name.contains("..")) throw new FileNotFoundException("bad name");
        return new File(dir(getContext()), name);
    }

    @Override public boolean onCreate() { return true; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = resolve(uri);
        File d = f.getParentFile();
        if (d != null && !d.exists()) d.mkdirs();
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.parseMode(mode));
    }

    @Override public String getType(Uri uri) {
        String n = uri.getLastPathSegment();
        return n != null && n.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
    }

    /** الاسم والحجم: أندرويد بيسأل عنهم لما بيعرض الصورة في منتقي الملفات. */
    @Override public Cursor query(Uri uri, String[] projection, String sel, String[] args, String sort) {
        try {
            File f = resolve(uri);
            String[] cols = projection != null ? projection : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
            MatrixCursor c = new MatrixCursor(cols);
            Object[] row = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = f.getName();
                else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = f.length();
                else row[i] = null;
            }
            c.addRow(row);
            return c;
        } catch (Exception e) { return null; }
    }

    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}
