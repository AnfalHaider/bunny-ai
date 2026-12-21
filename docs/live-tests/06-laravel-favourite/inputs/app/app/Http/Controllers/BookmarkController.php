<?php
namespace App\Http\Controllers;

use App\Models\Bookmark;

class BookmarkController extends Controller
{
    public function index()
    {
        // members see their own, admins see all
        $q = auth()->user()->role === 'admin' ? Bookmark::query() : Bookmark::where('user_id', auth()->id());
        return view('bookmarks.index', ['bookmarks' => $q->latest()->get()]);
    }

    public function destroy(Bookmark $bookmark)
    {
        abort_unless(auth()->user()->role === 'admin' || $bookmark->user_id === auth()->id(), 403);
        $bookmark->delete();
        return back();
    }
}
