const path = require('path');
const fs = require('fs');
const webpack = require('webpack');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const TerserPlugin = require('terser-webpack-plugin');
const replacer = require('replacer-util').replacer;
const util = require('util');
const exec = util.promisify(require('child_process').exec);

const OUTPUT_ROOT_DIRECTORY = 'dist';
const DEV_SERVER_BASE_PORT = 9000;
process.env.WEBPACK_DEV_SERVER_BASE_PORT = process.env.WEBPACK_DEV_SERVER_BASE_PORT || String(DEV_SERVER_BASE_PORT);

// You can customize the output names and css prefix by passing environment variables to the build script, e.g.:
// ```
// OUTPUT_NAMESPACE=my.custom.namespace OUTPUT_FILENAME=my-custom-filename OUTPUT_CSS_PREFIX=mycssprefix npm run build:prod
// ```
const outputnames = {
  globalNamespace: process.env.OUTPUT_NAMESPACE || 'bitmovin.playerui',
  filename: process.env.OUTPUT_FILENAME || 'bitmovinplayer-ui',
  cssPrefix: process.env.OUTPUT_CSS_PREFIX || 'bmpui',
};

const globalNamespaceArray = outputnames.globalNamespace.split('.');

const LIGHTNING_MODULE_PATTERN = /[\\/](src[\\/]ts[\\/]lightning|node_modules[\\/]@lightningjs)[\\/]/;

module.exports = (env, { mode }) => {
  return {
    entry: {
      [outputnames.filename]: {
        import: ['./src/scss/bitmovinplayer-ui.scss', './src/ts/main.ts'],
        filename: './js/[name].js',
        library: {
          type: 'umd',
          name: {
            amd: '[name]',
            commonjs: '[name]',
            root: globalNamespaceArray,
          },
        },
      },
      demo: './src/scss/demo.scss',
      // Experimental Lightning UI, kept out of the main bundle
      [`${outputnames.filename}-lightning`]: {
        import: './src/ts/lightning/main.ts',
        filename: './js/[name].js',
        library: {
          type: 'umd',
          name: {
            amd: '[name]',
            commonjs: '[name]',
            root: [...globalNamespaceArray, 'lightning'],
          },
        },
      },
    },
    devtool: 'source-map',
    module: {
      rules: [
        {
          test: /\.ts?$/,
          loader: 'string-replace-loader',
          enforce: 'pre',
          exclude: /node_modules/,
          options: {
            multiple: [
              { search: '{{VERSION}}', replace: require('./package.json').version, flags: 'g' },
              { search: '{{PREFIX}}', replace: outputnames.cssPrefix, flags: 'g' },
              { search: '{{FILENAME}}', replace: outputnames.filename, flags: 'g' },
            ],
          },
        },
        {
          test: /\.ts?$/,
          use: [
            {
              loader: 'ts-loader',
              options: {
                // The npm package's typings come from `tsc` in CreateUiFrameworkFilesPlugin, which only follows
                // main.ts. Declarations from ts-loader would also cover the Lightning entry and ship as orphan typings.
                compilerOptions: {
                  declaration: false,
                },
              },
            },
          ],
          exclude: /node_modules/,
        },
        {
          // The Lightning renderer ships modern JavaScript (optional chaining, class fields, async functions) that TV
          // browsers before Chrome 80 cannot parse. Compile it down to ES2016, which keeps classes and arrow functions
          // that webOS 2018 (Chrome 53) supports.
          test: /\.js$/,
          include: /node_modules[\\/]@lightningjs[\\/]renderer[\\/]/,
          use: [
            {
              loader: 'ts-loader',
              options: {
                instance: 'lightning-renderer',
                transpileOnly: true,
                // Keep ES modules for webpack; with an ES module target TypeScript would otherwise fall back to the
                // 'classic' resolution, which the repo's resolveJsonModule setting rejects
                compilerOptions: {
                  allowJs: true,
                  target: 'ES2016',
                  module: 'ESNext',
                  moduleResolution: 'bundler',
                  sourceMap: false,
                },
              },
            },
          ],
        },
        {
          test: /\.svg$/i,
          type: 'asset/inline',
        },
        {
          test: /\.s[ac]ss$/i,
          use: [
            {
              loader: MiniCssExtractPlugin.loader,
              options: {
                esModule: false,
              },
            },
            'css-loader',
            {
              loader: 'postcss-loader',
              options: {
                postcssOptions: {
                  plugins: [
                    [
                      require('postcss-inline-svg'),
                      'postcss-preset-env', // already includes autoprefixer
                    ],
                    mode === 'production' ? require('cssnano')({ preset: 'default' }) : null, // only minify css in production mode
                  ],
                },
              },
            },
            {
              loader: 'sass-loader',
              options: {
                additionalData: `$prefix: ${outputnames.cssPrefix};`, // overrides the default `prefix` variable in _variables.scss
              },
            },
          ],
          exclude: /node_modules/,
        },
      ],
    },
    plugins: [
      new MiniCssExtractPlugin({
        filename: './css/[name].css',
        runtime: false,
      }),
      new HtmlWebpackPlugin({
        template: './src/html/index.html',
        filename: './index.html',
        inject: false,
        minify: false,
      }),
      new HtmlWebpackPlugin({
        template: './src/html/simple.html',
        filename: './simple.html',
        inject: false,
        minify: false,
      }),
      new HtmlWebpackPlugin({
        template: './src/html/lightning.html',
        filename: './lightning.html',
        inject: false,
        minify: false,
      }),
      // The renderer is Apache-2.0 and its NOTICE must ship with it. Minification drops the plain license headers;
      // Terser extracts this `/*!` banner into the bundle's `.LICENSE.txt` file instead.
      new webpack.BannerPlugin({
        include: new RegExp(`${outputnames.filename}-lightning\\.js$`),
        banner: [
          '@lightningjs/renderer',
          fs.readFileSync(path.join(__dirname, 'node_modules/@lightningjs/renderer/NOTICE'), 'utf8').trim(),
          'Full license text: http://www.apache.org/licenses/LICENSE-2.0',
        ].join('\n\n'),
      }),
      {
        // The Lightning UI is a separate, opt-in bundle. Fail the build if any of its code, or the renderer, ends up
        // in the main bundle, e.g. through an import from the HTML UI.
        apply: compiler => {
          compiler.hooks.thisCompilation.tap('LightningIsolationPlugin', compilation => {
            compilation.hooks.afterSeal.tap('LightningIsolationPlugin', () => {
              const entrypoint = compilation.entrypoints.get(outputnames.filename);
              const leaked = new Set();
              for (const chunk of entrypoint.chunks.flatMap(chunk => [...chunk.getAllReferencedChunks()])) {
                for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk)) {
                  // Production builds concatenate modules, which hides the inner ones behind the root module
                  for (const inner of module.modules || [module]) {
                    if (inner.resource && LIGHTNING_MODULE_PATTERN.test(inner.resource)) {
                      leaked.add(path.relative(__dirname, inner.resource));
                    }
                  }
                }
              }
              if (leaked.size > 0) {
                compilation.errors.push(
                  new compiler.webpack.WebpackError(
                    `The ${outputnames.filename} bundle must not contain Lightning UI code:\n  ${[...leaked].join('\n  ')}`,
                  ),
                );
              }
            });
          });
        },
      },
      {
        apply: compiler => {
          const isDevServer = process.env.WEBPACK_SERVE;

          if (!isDevServer) {
            // Doing this with the webpack-dev-server leads to an endless loop, so this is only done for normal builds
            compiler.hooks.done.tapPromise('CreateUiFrameworkFilesPlugin', async () => {
              await createJavascriptUiFrameworkFilesWithReplacedPrefix();
            });
          } else {
            console.warn('Skipping creation of individual UI Framework JS files when using Webpack-Dev-Server');
          }
        },
      },
    ],
    resolve: {
      extensions: ['.ts', '.js', '.scss', '.css'],
    },
    optimization: {
      minimizer: [
        new TerserPlugin({
          terserOptions: {
            keep_classnames: true,
            keep_fnames: true,
          },
        }),
      ],
    },
    output: {
      path: path.resolve(__dirname, OUTPUT_ROOT_DIRECTORY),
      publicPath: '',
      clean: true,
    },
    devServer: {
      static: {
        directory: path.join(__dirname, OUTPUT_ROOT_DIRECTORY),
      },
      allowedHosts: 'all',
      port: 'auto',
      hot: true,
      client: {
        overlay: {
          errors: true,
          warnings: true,
        },
      },
    },
    target: ['web', 'es5'],
  };
};

async function createJavascriptUiFrameworkFilesWithReplacedPrefix() {
  await exec('npx tsc'); // run the typescript compiler to generate the individual UI Framework JS files in `dist/js/framework/`
  const options = {
    templatingOn: false, // disable liquid syntax to avoid issues with {{ and }}
    find: '{{PREFIX}}',
    replacement: outputnames.cssPrefix,
  };

  replacer.transform(`${OUTPUT_ROOT_DIRECTORY}/js/framework`, `${OUTPUT_ROOT_DIRECTORY}/js/framework`, options);
}
