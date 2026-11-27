<?php

namespace Concept7\StatamicBardSetClipboard;

use Statamic\Providers\AddonServiceProvider;

class ServiceProvider extends AddonServiceProvider
{
    protected $scripts = [
        __DIR__.'/../resources/js/cp.js',
    ];

    public function bootAddon(): void
    {
        $this->loadJsonTranslationsFrom(__DIR__.'/../lang');
    }
}
