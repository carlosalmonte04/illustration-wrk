const path = require("path");
const CssMinimizerPlugin = require("css-minimizer-webpack-plugin");
const HtmlWebpackPlugin = require("html-webpack-plugin");
const { SubresourceIntegrityPlugin } = require("webpack-subresource-integrity");
const CopyWebpackPlugin = require("copy-webpack-plugin");

const htmlMinify = {
  collapseBooleanAttributes: true,
  collapseWhitespace: false,
  conservativeCollapse: false,
  decodeEntities: true,
  html5: true,
  keepClosingSlash: true,
  minifyCSS: { level: 2 },
  minifyJS: true,
  minifyURLs: false,
  removeAttributeQuotes: true,
  removeComments: true,
  removeEmptyAttributes: false,
  removeRedundantAttributes: true,
  removeScriptTypeAttributes: true,
  removeStyleLinkTypeAttributes: true,
  sortAttributes: true,
  sortClassName: true,
  useShortDoctype: true,
};

module.exports = {
  mode: "production",
  entry: {
    "root-manifest-icons": "./static/manifest-icons.js",
    "lost-in-translation-manifest-icons":
      "./lost-in-translation/assets/manifest-icons.js",
  },
  output: {
    path: path.resolve(__dirname, "dist"),
    filename: "static/[name].[contenthash].js",
    publicPath: "/",
    clean: true,
    crossOriginLoading: 'anonymous'
  },
  devServer: {
    port: 3000,
    hot: true
  },
  optimization: {
    realContentHash: false,
    minimize: true,
    minimizer: [
      new CssMinimizerPlugin({
        minimizerOptions: {
          preset: [
            "default",
            {
              discardComments: { removeAll: true },
            },
          ],
        },
      }),
    ],
  },
  module: {
    rules: [
      {
        test: /android-chrome-(?:192x192|512x512)\.png$/i,
        exclude: path.resolve(__dirname, "lost-in-translation"),
        type: "asset/resource",
        generator: {
          filename: "static/[name][ext]",
        },
      },
      {
        test: /android-chrome-(?:192x192|512x512)\.png$/i,
        include: path.resolve(__dirname, "lost-in-translation"),
        type: "asset/resource",
        generator: {
          filename: "static/lost-in-translation/[name][ext]",
        },
      },
      {
        test: /\.(?:js|png|jpe?g|webp|ico|css|webmanifest)$/i,
        exclude: [
          path.resolve(__dirname, "lost-in-translation"),
          path.resolve(__dirname, "static/manifest-icons.js"),
          /android-chrome-(?:192x192|512x512)\.png$/i,
        ],
        type: "asset/resource",
        generator: {
          filename: "static/[name].[contenthash][ext]",
        },
      },
      {
        test: /\.(?:js|png|jpe?g|webp|ico|css|webmanifest)$/i,
        include: path.resolve(__dirname, "lost-in-translation"),
        exclude: [
          path.resolve(
            __dirname,
            "lost-in-translation/assets/manifest-icons.js"
          ),
          /android-chrome-(?:192x192|512x512)\.png$/i,
        ],
        type: "asset/resource",
        generator: {
          filename: "static/lost-in-translation/[name].[contenthash][ext]",
        },
      },
      {
        test: /\.html$/i,
        loader: "html-loader",
      },
    ],
  },
  plugins: [
    new HtmlWebpackPlugin({
      template: "./index.html",
      minify: htmlMinify,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "lost-in-translation/index.html",
      ),
      filename: "lost-in-translation/index.html",
      minify: htmlMinify,
    }),
    new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "lost-in-translation/privacy-policy/index.html",
      ),
      filename: "lost-in-translation/privacy-policy/index.html",
      minify: htmlMinify,
    }),
        new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "lost-in-translation/excerpts_1/index.html",
      ),
      filename: "lost-in-translation/excerpts_1/index.html",
      minify: htmlMinify,
    }),
        new HtmlWebpackPlugin({
      template: path.resolve(
        __dirname,
        "lost-in-translation/excerpts_2/index.html",
      ),
      filename: "lost-in-translation/excerpts_2/index.html",
      minify: htmlMinify,
    }),
    new SubresourceIntegrityPlugin({
      hashFuncNames: ['sha384'],
      enabled: 'auto',
    }),
  ],
};
