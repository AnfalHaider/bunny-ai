<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void { Schema::create('bookmarks', function (Blueprint $t) { $t->id(); $t->foreignId('user_id'); $t->string('title'); $t->string('url'); $t->timestamps(); }); }
    public function down(): void { Schema::dropIfExists('bookmarks'); }
};
