<h1>Bookmarks</h1>
<ul>
@foreach ($bookmarks as $b)
  <li>
    <a href="{{ $b->url }}">{{ $b->title }}</a>
    <form method="post" action="{{ route('bookmarks.destroy', $b) }}">@csrf @method('DELETE')<button>Delete</button></form>
  </li>
@endforeach
</ul>
